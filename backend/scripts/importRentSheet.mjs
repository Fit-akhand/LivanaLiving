// Loads the monthly RENT SHEET (.xlsx) into a database ON THIS COMPUTER, in a separate test business.
//
//   node backend/scripts/importRentSheet.mjs "<file.xlsx>"            show what would be loaded (writes nothing)
//   node backend/scripts/importRentSheet.mjs "<file.xlsx>" --load     load it
//   node backend/scripts/importRentSheet.mjs --remove                 delete only this imported business
//
// Default database: livana_import_preview (not the real one, not the demo one). Change it with IMPORT_MONGODB_URI.
// The sheet has no phone numbers, no joining dates and no gender, so those are filled with CLEAR PLACEHOLDERS:
// phone 71000xxxxx, joining date 01/11/2026, gender OTHER. Replace them in the app.
import fs from 'node:fs'
import path from 'node:path'
import zlib from 'node:zlib'
import { fileURLToPath } from 'node:url'

const URI = process.env.IMPORT_MONGODB_URI || 'mongodb://127.0.0.1:27019/livana_import_preview?directConnection=true'
const REMOTE_OK = process.env.IMPORT_ALLOW_REMOTE === 'yes'
if (!REMOTE_OK && !['127.0.0.1', 'localhost'].includes(new URL(URI).hostname)) { console.error('Refusing to run: only a database on this computer is allowed.'); process.exit(1) }
const args = process.argv.slice(2)
const file = args.find((a) => !a.startsWith('--'))
const LOAD = args.includes('--load')
// IMPORT_USE_ORG="Livana Living" loads into that existing business (its owner is kept) instead of making a test one.
const USE_ORG = process.env.IMPORT_USE_ORG || ''
const NAME = USE_ORG || 'Livana Import (from rent sheet)'
const PROPERTY = 'Sector 58 (name from rent sheet file)'

// ── Read the .xlsx without any library (a .xlsx is a zip of XML files) ──
function unzip(buffer) {
  const files = {}
  let end = buffer.length - 22
  while (buffer.readUInt32LE(end) !== 0x06054b50) end -= 1
  let p = buffer.readUInt32LE(end + 16)
  for (let n = buffer.readUInt16LE(end + 10); n > 0; n -= 1) {
    const method = buffer.readUInt16LE(p + 10), size = buffer.readUInt32LE(p + 20)
    const nameLen = buffer.readUInt16LE(p + 28), extraLen = buffer.readUInt16LE(p + 30), commentLen = buffer.readUInt16LE(p + 32)
    const offset = buffer.readUInt32LE(p + 42), name = buffer.toString('utf8', p + 46, p + 46 + nameLen)
    const start = offset + 30 + buffer.readUInt16LE(offset + 26) + buffer.readUInt16LE(offset + 28)
    const raw = buffer.subarray(start, start + size)
    files[name] = method === 0 ? raw : zlib.inflateRawSync(raw)
    p += 46 + nameLen + extraLen + commentLen
  }
  return files
}
const decode = (s) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&')
function sheetRows(files, sheetFile) {
  const shared = [...files['xl/sharedStrings.xml'].toString('utf8').matchAll(/<si>([\s\S]*?)<\/si>/g)].map((m) => decode([...m[1].matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)].map((t) => t[1]).join('')))
  const rows = []
  for (const row of files[sheetFile].toString('utf8').matchAll(/<row [^>]*>([\s\S]*?)<\/row>/g)) {
    const cells = {}
    for (const c of row[1].matchAll(/<c r="([A-Z]+)\d+"([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const v = c[3]?.match(/<v>([\s\S]*?)<\/v>/)
      if (v) cells[c[1]] = /t="s"/.test(c[2]) ? shared[Number(v[1])] : decode(v[1])
    }
    rows.push(cells)
  }
  return rows
}
const num = (v) => (/^-?\d+(\.\d+)?$/.test(String(v ?? '').trim()) ? Number(v) : 0)
const dateOf = (serial) => (num(serial) > 40000 ? new Date(Date.UTC(1899, 11, 30) + num(serial) * 86400000) : null)

const OWNER = { email: 'import.owner@livana.test', phone: '7100000000' }

if (!file && !args.includes('--remove')) { console.error('Give the .xlsx file, or --remove.'); process.exit(1) }

// ── Turn rows into rooms, beds and residents ──
const rooms = new Map()
const issues = []
let placeholder = 0
if (file) {
  const files = unzip(fs.readFileSync(file))
  const rows = sheetRows(files, 'xl/worksheets/sheet1.xml')
  for (const r of rows.slice(1)) {
    const room = String(r.A ?? '').trim(), raw = String(r.B ?? '').trim()
    if (!raw || !room || room === '_' || raw === 'Name') continue
    if (!rooms.has(room)) rooms.set(room, [])
    const vacant = raw.toUpperCase() === 'VACANT'
    const name = raw.replace(/\([^)]*\)/g, '').replace(/\s+/g, ' ').trim()
    if (!vacant && /\(|\//.test(raw)) issues.push(`Room ${room}: name "${raw}" has a note or several people; saved as "${name}".`)
    const cycle = String(r.D ?? '').trim()
    const total = num(r.J), paidParts = { company: num(r.K), cash: num(r.L), rishabh: num(r.M), adjust: num(r.N), advance: num(r.P) }
    const paid = Object.values(paidParts).reduce((a, b) => a + b, 0), deductions = num(r.Q)
    rooms.get(room).push(vacant ? { vacant: true } : {
      name, rent: num(r.E), security: num(r.C), dueDay: cycle.startsWith('15') ? 15 : 1, cycle, total, paidParts, paid, deductions,
      pending: num(r.R), date: dateOf(r.S), utr: String(r.T ?? '').trim(), remark: String(r.U ?? '').trim(),
    })
  }
}
const all = [...rooms.values()].flat()
const people = all.filter((b) => !b.vacant)
if (file) {
  console.log(`Rooms: ${rooms.size}   beds: ${all.length}   vacant: ${all.length - people.length}   residents: ${people.length}`)
  console.log(`Rent per month: ${people.reduce((a, b) => a + b.rent, 0)}   security held: ${people.reduce((a, b) => a + b.security, 0)}   pending (sheet): ${people.reduce((a, b) => a + b.pending, 0)}`)
  console.log(`Paid in the sheet: company/UPI ${people.reduce((a, b) => a + b.paidParts.company, 0)}, cash ${people.reduce((a, b) => a + b.paidParts.cash + b.paidParts.rishabh, 0)}, security adjusted ${people.reduce((a, b) => a + b.paidParts.adjust, 0)}, advance ${people.reduce((a, b) => a + b.paidParts.advance, 0)}`)
  console.log(`Residents with no rent cycle written (set to day 1): ${people.filter((b) => !b.cycle).length}`)
  console.log(`Residents with no rent amount: ${people.filter((b) => !b.rent).length}`)
  for (const line of issues) console.log('Note:', line)
}
if (file && !LOAD) { console.log('\nNothing was written. Add --load to load it.'); process.exit(0) }

// ── Write to the local database ──
Object.assign(process.env, { MONGODB_URI: URI, WHATSAPP_PROVIDER: 'console', SMS_PROVIDER: 'console', EMAIL_PROVIDER: 'console', CLOUDINARY_CLOUD_NAME: '', CLOUDINARY_API_KEY: '', CLOUDINARY_API_SECRET: '' })
const here = path.dirname(fileURLToPath(import.meta.url))
const print = console.log.bind(console)
console.log = () => {}
const mongoose = (await import('mongoose')).default
await mongoose.connect(URI)
const M = {}
for (const n of ['User', 'Organization', 'Property', 'Room', 'Bed', 'Tenant', 'Allocation', 'RentPlan', 'RentDue', 'Payment', 'Deposit', 'PaymentSettings', 'Counter']) M[n] = (await import(path.join(here, '..', 'src', 'models', `${n}.js`))).default

const existing = await M.Organization.findOne({ name: NAME })
if (USE_ORG && !existing) { print(`No business named "${USE_ORG}" was found. Nothing was written.`); await mongoose.disconnect(); process.exit(1) }
if (args.includes('--remove')) {
  if (USE_ORG) {
    const props = await M.Property.find({ organization: existing._id, name: PROPERTY }).distinct('_id')
    for (const [n, Model] of Object.entries(M)) if (!['User', 'Organization', 'PaymentSettings', 'Counter'].includes(n) && Model.schema.path('property')) await Model.deleteMany({ property: { $in: props } })
    await M.Property.deleteMany({ _id: { $in: props } })
    print('Imported property and its data removed. The business and owner were kept.')
    await mongoose.disconnect(); process.exit(0)
  }
  if (existing) {
    const props = await M.Property.find({ organization: existing._id }).distinct('_id')
    for (const [n, Model] of Object.entries(M)) {
      if (['User', 'Organization'].includes(n)) continue
      if (Model.schema.path('organization')) await Model.deleteMany({ organization: existing._id })
      else if (Model.schema.path('property')) await Model.deleteMany({ property: { $in: props } })
    }
    await M.User.deleteMany({ organization: existing._id }); await M.User.deleteMany({ email: OWNER.email })
    await M.Organization.deleteOne({ _id: existing._id })
    print('Imported business removed.')
  } else print('Nothing to remove.')
  await mongoose.disconnect(); process.exit(0)
}
if (USE_ORG ? await M.Property.exists({ organization: existing._id, name: PROPERTY }) : existing) { print('Already loaded. Run with --remove first.'); await mongoose.disconnect(); process.exit(0) }

const bcrypt = (await import('bcryptjs')).default
const crypto = await import('node:crypto')
const password = `Import-${crypto.randomBytes(6).toString('base64url')}`
const owner = USE_ORG ? await M.User.findById(existing.owner) : await M.User.create({ name: 'Import Owner', role: 'BUSINESS_OWNER', phone: OWNER.phone, email: OWNER.email, status: 'ACTIVE', passwordHash: await bcrypt.hash(password, 12) })
const org = USE_ORG ? existing : await M.Organization.create({ name: NAME, owner: owner._id, phone: OWNER.phone })
if (!USE_ORG) { owner.organization = org._id; await owner.save() }
const property = await M.Property.create({ organization: org._id, name: PROPERTY, type: 'PG', address: 'Placeholder address (from rent sheet)', city: 'Noida', state: 'Uttar Pradesh', pincode: '201301' })
const month = '2026-11', moveIn = new Date('2026-11-01')
let n = 0, payments = 0
for (const [roomNo, slots] of rooms) {
  const capacity = slots.length
  const room = await M.Room.create({ organization: org._id, property: property._id, roomNumber: roomNo, floor: roomNo.length >= 3 ? Number(roomNo[0]) : 0, capacity, type: ['SINGLE', 'DOUBLE', 'TRIPLE', 'DORMITORY'][Math.min(capacity, 4) - 1] })
  for (const [i, slot] of slots.entries()) {
    const bed = await M.Bed.create({ organization: org._id, property: property._id, room: room._id, bedNumber: String.fromCharCode(65 + i), status: slot.vacant ? 'AVAILABLE' : 'OCCUPIED' })
    if (slot.vacant) continue
    n += 1
    const tenant = await M.Tenant.create({ organization: org._id, property: property._id, name: slot.name, phone: `71000${String(10000 + n)}`, gender: 'OTHER', moveInDate: moveIn, status: 'ACTIVE' })
    const allocation = await M.Allocation.create({ organization: org._id, property: property._id, tenant: tenant._id, room: room._id, bed: bed._id, startDate: moveIn, createdBy: owner._id })
    const plan = await M.RentPlan.collection.insertOne({ organization: org._id, property: property._id, tenant: tenant._id, allocation: allocation._id, monthlyRent: slot.rent, dueDay: slot.dueDay, startDate: moveIn, status: 'ACTIVE', createdBy: owner._id })
    if (slot.security > 0) await M.Deposit.collection.insertOne({ organization: org._id, property: property._id, tenant: tenant._id, amount: slot.security, agreedAmount: slot.security, receivedOn: '2026-11-01', method: 'UPI', status: 'HELD', createdBy: owner._id, createdAt: moveIn, updatedAt: moveIn })
    // November bill = what the sheet says is owed (rent + last pending) minus deductions, so "pending" matches the sheet.
    const amount = Math.max(slot.total - slot.deductions, 0)
    if (!amount) continue
    const paid = Math.min(slot.paid, amount)
    const due = await M.RentDue.create({ organization: org._id, property: property._id, tenant: tenant._id, allocation: allocation._id, rentPlan: plan.insertedId, billingMonth: month, dueDate: new Date(`${month}-${String(slot.dueDay).padStart(2, '0')}`), amount, paidAmount: paid, status: paid >= amount ? 'PAID' : paid ? 'PARTIAL' : 'OVERDUE' })
    const when = slot.date || new Date(`${month}-05`)
    for (const [part, value, method, note] of [['company', slot.paidParts.company, 'UPI', null], ['cash', slot.paidParts.cash, 'CASH', null], ['rishabh', slot.paidParts.rishabh, 'CASH', 'Collected by the manager (Rishabh)'], ['adjust', slot.paidParts.adjust, 'CASH', 'Adjusted from security deposit'], ['advance', slot.paidParts.advance, 'CASH', 'Advance rent (from sheet)']]) {
      if (value <= 0) continue
      payments += 1
      await M.Payment.create({ organization: org._id, property: property._id, tenant: tenant._id, rentDue: due._id, amount: value, method, status: 'VERIFIED', transactionReference: method === 'UPI' && slot.utr && !/cash/i.test(slot.utr) ? slot.utr : null, paymentDate: when, recordedBy: owner._id, verifiedBy: owner._id, verifiedAt: when, receiptNumber: `IMP-${payments}`, ...(note ? { notes: note } : {}) })
    }
  }
}
print(`Loaded into ${new URL(URI).pathname.slice(1).split('?')[0]}: ${rooms.size} rooms, ${n} residents, ${payments} payments.`)
if (!USE_ORG) print(`Sign in as ${OWNER.email} (password written to import-logins.txt, not kept in git).`)
if (!USE_ORG) fs.writeFileSync(path.join(here, '..', '..', 'import-logins.txt'), `Import owner: ${OWNER.email}\nPassword: ${password}\n`)
await mongoose.disconnect()
