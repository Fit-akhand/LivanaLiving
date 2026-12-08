// Fills the DEMO database on this computer (livana_demo) with a made-up business, so every screen has something
// on it. The real local database, livana_living_local, is not used. Nothing is sent anywhere: messages print to the log and files are kept in
// the local database.
//
//   node backend/scripts/seedLocalDemo.mjs            create the demo business
//   node backend/scripts/seedLocalDemo.mjs --remove   delete only that demo business
//
// Sign-in details are written to local-demo-logins.txt in the project folder (not kept in git).
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import zlib from 'node:zlib'
import { fileURLToPath } from 'node:url'

const URI = process.env.DEMO_MONGODB_URI || 'mongodb://127.0.0.1:27019/livana_demo?directConnection=true'
if (!['127.0.0.1', 'localhost'].includes(new URL(URI).hostname)) {
  console.error('Refusing to run: this script only works on a database on this computer.')
  process.exit(1)
}
// Set before anything loads .env, so real providers and cloud storage are never used.
Object.assign(process.env, { MONGODB_URI: URI, WHATSAPP_PROVIDER: 'console', SMS_PROVIDER: 'console', EMAIL_PROVIDER: 'console', CLOUDINARY_CLOUD_NAME: '', CLOUDINARY_API_KEY: '', CLOUDINARY_API_SECRET: '' })

const here = path.dirname(fileURLToPath(import.meta.url))
const from = (file) => import(path.join(here, '..', 'src', file))
const print = console.log.bind(console)
console.log = () => {}

const mongoose = (await import('mongoose')).default
const bcrypt = (await import('bcryptjs')).default
await mongoose.connect(URI)

const names = ['User', 'Organization', 'Property', 'Room', 'Bed', 'Tenant', 'Allocation', 'RentPlan', 'RentDue', 'Payment', 'Deposit', 'Expense', 'Complaint', 'Announcement', 'Enquiry', 'Booking', 'FoodMenu', 'PropertyListing', 'Employee', 'PropertyManagerAssignment', 'StaffAssignment', 'GuestPass', 'PaymentSettings', 'SignedDocument', 'StoredFile', 'Notification', 'MessageLog', 'Counter', 'DocumentTemplate', 'FinanceSettings', 'NotificationSettings', 'Attendance', 'Payroll', 'PayrollAdjustment', 'ManagerInvitation', 'StaffInvitation', 'TenantInvitation', 'TenantLink', 'PropertyListing', 'JobRun', 'IdCheck', 'GatewayOrder', 'Advance']
const M = {}
for (const name of names) M[name] = (await from(`models/${name}.js`)).default

const NAME = 'Livana Living Test (made-up data)'
const OWNER_EMAIL = 'demo.owner@livana.test'
const logins = path.join(here, '..', '..', 'local-demo-logins.txt')

const existing = await M.Organization.findOne({ name: NAME })
if (process.argv.includes('--remove')) {
  if (!existing) print('There is no demo business to remove.')
  else {
    const users = await M.User.find({ organization: existing._id }).distinct('_id')
    const properties = await M.Property.find({ organization: existing._id }).distinct('_id')
    for (const [name, Model] of Object.entries(M)) {
      if (['User', 'Organization'].includes(name)) continue
      if (Model.schema.path('organization')) await Model.deleteMany({ organization: existing._id })
      else if (Model.schema.path('property')) await Model.deleteMany({ property: { $in: properties } })
    }
    await M.User.deleteMany({ _id: { $in: users } })
    await M.Organization.deleteOne({ _id: existing._id })
    fs.rmSync(logins, { force: true })
    print('Demo business removed. Nothing else was touched.')
  }
  await mongoose.disconnect()
  process.exit(0)
}
if (existing) {
  print('The demo business is already there. Use --remove first to make it again.')
  await mongoose.disconnect()
  process.exit(0)
}
const taken = await M.User.exists({ $or: [{ email: /@livana\.test$/ }, { phone: /^70000000\d\d$/ }] })
if (taken) {
  print('Some demo phone numbers or e-mails are already used by another account. Nothing was created.')
  await mongoose.disconnect()
  process.exit(1)
}
await Promise.all(Object.values(mongoose.models).map((model) => model.init()))

// ── Small helpers ───────────────────────────────────
const { todayInIndia, addDays } = await from('utils/passRules.js')
const today = todayInIndia()
const at = (offset) => new Date(addDays(today, offset))
let seed = 7
const random = (n) => { seed = (seed * 48271) % 2147483647; return seed % n }
const pick = (list) => list[random(list.length)]
const monthBack = (back) => { const [y, mo] = today.split('-').map(Number); return new Date(Date.UTC(y, mo - 1 - back, 1)).toISOString().slice(0, 7) }

const crcTable = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0 })
const crc = (buffer) => { let c = 0xffffffff; for (const byte of buffer) c = crcTable[(c ^ byte) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0 }
const chunk = (type, data) => { const body = Buffer.concat([Buffer.from(type), data]); const out = Buffer.alloc(12 + data.length); out.writeUInt32BE(data.length, 0); body.copy(out, 4); out.writeUInt32BE(crc(body), 8 + data.length); return out }
const png = (width, height, colorAt) => {
  const raw = Buffer.alloc((width * 3 + 1) * height)
  for (let y = 0; y < height; y += 1) for (let x = 0; x < width; x += 1) raw.set(colorAt(x, y), y * (width * 3 + 1) + 1 + x * 3)
  const head = Buffer.alloc(13); head.writeUInt32BE(width, 0); head.writeUInt32BE(height, 4); head.set([8, 2, 0, 0, 0], 8)
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))])
}
const COLORS = [[47, 111, 143], [122, 79, 154], [176, 84, 52], [52, 128, 92], [160, 61, 96], [80, 96, 160]]
// A plain figure for a "photo" and a striped card for an "ID": clearly made-up pictures.
const photoPng = (i) => png(240, 240, (x, y) => ((x - 120) ** 2 + (y - 95) ** 2 < 2300 || (x - 120) ** 2 + (y - 265) ** 2 < 11000 ? [255, 255, 255] : COLORS[i % COLORS.length]))
const idPng = (i) => png(360, 226, (x, y) => (y < 44 ? COLORS[i % COLORS.length] : x > 20 && x < 110 && y > 66 && y < 186 ? [170, 178, 190] : x > 130 && x < 330 && [78, 108, 138, 168].some((top) => y > top && y < top + 12) ? [110, 118, 132] : [236, 238, 242]))
const signature = `data:image/png;base64,${png(420, 150, (x, y) => (Math.abs(y - (75 + 32 * Math.sin(x / 23) + 12 * Math.sin(x / 7))) < 2.5 && x > 30 && x < 390 ? [20, 20, 60] : [255, 255, 255 - ((x * y) % 3)])).toString('base64')}`

// ── Business, people who run it ─────────────────────
const password = `Demo-${crypto.randomBytes(6).toString('base64url')}`
const passwordHash = await bcrypt.hash(password, 12)
const person = (name, role, n, extra = {}) => M.User.create({ name, role, phone: `70000000${String(n).padStart(2, '0')}`, email: extra.email || `demo.${name.split(' ')[0].toLowerCase()}@livana.test`, status: 'ACTIVE', passwordHash, ...extra })
const owner = await person('Demo Owner', 'BUSINESS_OWNER', 1, { email: OWNER_EMAIL })
const org = await M.Organization.create({ name: NAME, owner: owner._id, phone: '7000000001' })
owner.organization = org._id
await owner.save()
const managers = [await person('Priya Sharma', 'PROPERTY_MANAGER', 11, { organization: org._id }), await person('Rahul Verma', 'PROPERTY_MANAGER', 12, { organization: org._id })]
const staff = [await person('Sunil Yadav', 'STAFF', 21, { organization: org._id }), await person('Geeta Devi', 'STAFF', 22, { organization: org._id }), await person('Imran Khan', 'STAFF', 23, { organization: org._id })]

const { MANAGER_ALLOWED_PERMISSIONS } = await from('constants/managerPermissions.js')
const { STAFF_ALLOWED_PERMISSIONS } = await from('constants/staffPermissions.js')
const places = [['Demo House One', 'New Delhi', 'Delhi', '110000'], ['Demo House Two', 'New Delhi', 'Delhi', '110000'], ['Demo House Three', 'New Delhi', 'Delhi', '110000']]
const properties = []
for (const [name, city, state, pincode] of places) properties.push(await M.Property.create({ organization: org._id, name, type: 'PG', address: `${name}, made-up address`, city, state, pincode }))
// The maintenance login, with the same password as the others.
await person('Demo Admin', 'BUSINESS_OWNER', 91, { organization: org._id, email: 'demo.admin@livana.test', isSupport: true })
// Made-up prices and facilities. The third house has none, to show "Ask for price".
const included = ['Food', 'Laundry', 'Wi-Fi', 'Housekeeping', 'Power backup']
const offers = [{ monthlyPrice: 14000, deposit: 14000, facilities: included }, { monthlyPrice: 16500, deposit: 16500, facilities: [...included, 'Air conditioning'] }]
for (const [i, offer] of offers.entries()) await M.Property.updateOne({ _id: properties[i]._id }, { $set: { offer } })
await M.Organization.updateOne({ _id: org._id }, { $set: { publicSlug: 'livana-demo' } })
for (const [i, property] of properties.entries()) await M.PropertyListing.create({ organization: org._id, property: property._id, published: true, slug: `demo-house-${i + 1}`, audience: 'ANY', headline: 'Made-up listing for trying the app', contactPhone: '7000000001', ...(i === 0 ? { reserveEnabled: true, reserveAmount: 5000, reserveTerms: 'Made-up rules for the demo: the token is returned if we cannot give you a bed.' } : {}) })
for (const [i, property] of properties.entries()) {
  const manager = managers[i === 2 ? 1 : 0]
  await M.PropertyManagerAssignment.create({ manager: manager._id, property: property._id, assignedBy: owner._id, permissions: MANAGER_ALLOWED_PERMISSIONS })
  await M.StaffAssignment.create({ staff: staff[i]._id, property: property._id, assignedBy: owner._id, designation: ['Caretaker', 'Warden', 'Front desk'][i], permissions: STAFF_ALLOWED_PERMISSIONS })
  await M.PaymentSettings.create({ organization: org._id, property: property._id, upiId: 'demo-only@invalid', accountName: 'Demo account (do not pay)', accountHolderName: 'Demo account (do not pay)', accountNumber: '000000000001', ifsc: 'DEMO0000001', bankName: 'Demo Bank (made up)', isEnabled: true })
}

const { STANDARD_MENU } = await import(path.join(here, '..', '..', 'frontend', 'src', 'utils', 'standardMenu.js'))
for (const property of properties) await M.FoodMenu.create({ organization: org._id, property: property._id, meals: STANDARD_MENU.meals, entries: STANDARD_MENU.entries, timings: { BREAKFAST: '8:00 - 10:00 AM', LUNCH: '1:00 - 3:00 PM', DINNER: '8:00 - 10:00 PM' }, note: 'SAMPLE MENU. Replace with the real menu.' })

// ── Rooms and beds ──────────────────────────────────
const beds = []
for (const [p, property] of properties.entries()) {
  for (const floor of [0, 1, 2]) {
    for (let r = 1; r <= 5; r += 1) {
      const capacity = [1, 2, 3, 2, 4][(r + p) % 5]
      const room = await M.Room.create({ organization: org._id, property: property._id, roomNumber: `${floor === 0 ? 'G' : floor}0${r}`, floor, capacity, type: ['SINGLE', 'DOUBLE', 'TRIPLE', 'DORMITORY'][Math.min(capacity, 4) - 1] })
      for (let b = 0; b < capacity; b += 1) {
        const broken = floor === 2 && r === 5 && b === 0
        const bed = await M.Bed.create({ organization: org._id, property: property._id, room: room._id, bedNumber: 'ABCD'[b], status: broken ? 'MAINTENANCE' : 'AVAILABLE' })
        beds.push({ bed, room, property })
      }
    }
  }
}

// ── Residents already living there ──────────────────
const first = ['Aman', 'Bhavya', 'Chirag', 'Divya', 'Esha', 'Farhan', 'Gauri', 'Harsh', 'Isha', 'Jatin', 'Kavya', 'Lokesh', 'Meera', 'Nikhil', 'Omkar', 'Pooja', 'Rohit', 'Sneha', 'Tarun', 'Urvi', 'Vikas', 'Yash', 'Zoya', 'Ankit']
const last = ['Verma', 'Shah', 'Mehta', 'Iyer', 'Kapoor', 'Ali', 'Joshi', 'Gupta', 'Roy', 'Rao', 'Sen', 'Menon', 'Das', 'Arora']
const free = beds.filter((b) => b.bed.status === 'AVAILABLE')
// Every property keeps some beds empty for bookings and visits.
const occupied = free.filter((_, i) => i % 4 !== 3)
let receipt = 1000
const residents = []
for (let i = 0; i < occupied.length; i += 1) {
  const { bed, room, property } = occupied[i]
  const name = `${first[i % first.length]} ${last[(i * 5) % last.length]}`
  const rent = { SINGLE: 11000, DOUBLE: 8500, TRIPLE: 7000, DORMITORY: 6000 }[room.type]
  const movedIn = -(40 + random(280))
  const kyc = i % 10 < 5 ? 'VERIFIED' : i % 10 < 7 ? 'SUBMITTED' : i % 10 < 8 ? 'REJECTED' : 'NOT_STARTED'
  const endOffset = i % 17 === 0 ? -(3 + random(20)) : i % 9 === 0 ? 5 + random(24) : i % 11 === 0 ? 35 + random(24) : 90 + random(240)
  const notice = i % 19 === 4
  const manager = managers[property._id.equals(properties[2]._id) ? 1 : 0]
  const tenant = await M.Tenant.create({
    organization: org._id, property: property._id, name, phone: `70000${String(10000 + i)}`, email: i === 0 ? 'demo.resident@livana.test' : null,
    gender: i % 2 ? 'FEMALE' : 'MALE', moveInDate: at(movedIn), status: notice ? 'NOTICE_PERIOD' : 'ACTIVE', ...(notice ? { expectedMoveOutDate: at(10 + random(20)) } : {}),
    agreementMonths: 11, lockInMonths: 3, agreementEndDate: at(endOffset),
  })
  if (kyc !== 'NOT_STARTED') {
    const documents = []
    for (const [kind, image] of [['PHOTO', photoPng(i)], ['ID_FRONT', idPng(i)], ...(i % 3 ? [['ID_BACK', idPng(i + 1)]] : [])]) {
      const file = await M.StoredFile.create({ organization: org._id, data: image, mimeType: 'image/png', bytes: image.length })
      documents.push({ kind, storage: 'database', fileId: file._id, mimeType: 'image/png', bytes: image.length, originalName: `${kind}.png`, uploadedBy: staff[0]._id })
    }
    await M.Tenant.updateOne({ _id: tenant._id }, {
      'kyc.status': kyc, 'kyc.documents': documents, 'kyc.rejectionReason': kyc === 'REJECTED' ? 'ID photo is not clear' : null,
      'kyc.details': { fatherName: `Suresh ${name.split(' ')[1]}`, motherName: `Sunita ${name.split(' ')[1]}`, permanentAddress: 'Made-up address, Sample City', idType: 'AADHAAR', idLast4: String(1000 + random(8999)), dateOfBirth: new Date('2001-05-14') },
      'kyc.police.status': i % 4 === 0 ? 'VERIFIED' : i % 4 === 1 ? 'SUBMITTED' : 'NOT_STARTED',
    })
  }
  const allocation = await M.Allocation.create({ organization: org._id, property: property._id, tenant: tenant._id, room: room._id, bed: bed._id, startDate: at(movedIn), createdBy: manager._id })
  await M.Bed.updateOne({ _id: bed._id }, { status: 'OCCUPIED' })
  const plan = await M.RentPlan.collection.insertOne({ organization: org._id, property: property._id, tenant: tenant._id, allocation: allocation._id, monthlyRent: rent, dueDay: 5, startDate: at(movedIn), status: 'ACTIVE', createdBy: owner._id })
  await M.Deposit.collection.insertOne({ organization: org._id, property: property._id, tenant: tenant._id, amount: i % 8 === 3 ? rent / 2 : rent, agreedAmount: rent, receivedOn: addDays(today, movedIn), method: 'UPI', status: 'HELD', createdBy: owner._id, createdAt: at(movedIn), updatedAt: at(movedIn) })

  for (let back = 3; back >= 0; back -= 1) {
    const month = monthBack(back)
    if (new Date(`${month}-28`) < at(movedIn)) continue
    // This month: most have paid, some part, some not at all, a few waiting to be verified.
    const state = back === 0 ? ['PAID', 'PAID', 'PAID', 'PAID', 'PAID', 'WAITING', 'PART', 'NONE', 'NONE', 'PAID'][(i + 3) % 10] : back === 1 && i % 13 === 0 ? 'NONE' : 'PAID'
    const dueDay = `${month}-05`
    const paid = state === 'PAID' ? rent : state === 'PART' ? Math.round(rent / 2) : 0
    const due = await M.RentDue.create({ organization: org._id, property: property._id, tenant: tenant._id, allocation: allocation._id, rentPlan: plan.insertedId, billingMonth: month, dueDate: new Date(dueDay), amount: rent, paidAmount: paid, status: paid >= rent ? 'PAID' : dueDay < today ? 'OVERDUE' : paid ? 'PARTIAL' : 'PENDING' })
    if (!paid && state !== 'WAITING') continue
    let day = addDays(`${month}-01`, random(back === 0 ? Math.max(1, Number(today.slice(8))) : 20))
    if (day > today) day = today
    const method = i % 3 === 0 ? 'CASH' : 'UPI'
    const verified = state !== 'WAITING'
    receipt += 1
    await M.Payment.create({ organization: org._id, property: property._id, tenant: tenant._id, rentDue: due._id, amount: verified ? paid : rent, method, status: verified ? 'VERIFIED' : 'PENDING', transactionReference: method === 'UPI' ? String(600000000000 + receipt * 977) : null, paymentDate: new Date(day), recordedBy: pick([manager, staff[0]])._id, ...(verified ? { verifiedBy: pick([owner, manager])._id, verifiedAt: new Date(day), receiptNumber: `DEMO-${receipt}` } : {}) })
  }
  residents.push({ tenant, allocation, bed, room, property, kyc, i })
}

// ── Agreements made and signed through the app's own steps ──
const { createAgreement, previewAgreement, signInPerson, signAsOwner } = await from('services/signingService.js')
let signed = 0
let waitingOwner = 0
const failures = []
for (const r of residents.filter((x) => x.kyc !== 'NOT_STARTED').slice(0, Math.floor(residents.length * 0.55))) {
  try {
    const preview = await previewAgreement({ user: owner, tenantId: r.tenant._id })
    const doc = await createAgreement({ user: owner, tenantId: r.tenant._id, terms: preview.terms })
    const sign = { signature, name: r.tenant.name, consent: true }
    if (r.i % 12 === 7) continue // left for the resident to sign
    await signInPerson({ user: owner, id: doc._id, input: sign, context: {} })
    if (r.i % 10 === 6) { waitingOwner += 1; continue }
    await signAsOwner({ user: owner, id: doc._id, input: { ...sign, name: owner.name }, context: {} })
    await M.Tenant.updateOne({ _id: r.tenant._id }, { agreementEndDate: r.tenant.agreementEndDate })
    signed += 1
  } catch (error) { failures.push(`agreement: ${error.message}`) }
}

// A resident who can sign in to the resident app.
const resident = await person('Aman Verma', 'TENANT', 31, { organization: org._id, email: 'demo.resident@livana.test' })
await M.Tenant.updateOne({ _id: residents[0].tenant._id }, { user: resident._id })

// ── Leads, visits and bookings made the way staff would ──
const { createEnquiry, addVisit } = await from('services/enquiryService.js')
const { createBooking } = await from('services/bookingService.js')
const { saveBookingDetails, addBookingDocument } = await from('services/bookingKycService.js')
const { moveIn } = await from('services/moveInService.js')
const empty = free.filter((slot) => !occupied.includes(slot))
const lead = (property, n, name, extra = {}) => createEnquiry({ user: owner, data: { propertyId: property._id, name, phone: `70000${String(20000 + n)}`, gender: n % 2 ? 'FEMALE' : 'MALE', source: ['WALK_IN', 'PHONE', 'WHATSAPP'][n % 3], moveInDate: at(7 + n), ...extra } })
for (const [n, name] of ['Ritika Bansal', 'Mohit Saini', 'Sana Sheikh', 'Deepak Nair', 'Anjali Rawat', 'Kunal Bhatt', 'Neha Kohli', 'Arjun Pillai'].entries()) {
  try {
    const property = properties[n % 3]
    const made = await lead(property, n, name)
    if (n >= 3) {
      const bed = empty.find((e) => e.property._id.equals(property._id))
      await addVisit({ user: owner, id: made._id, data: { on: at(-n), outcome: n % 2 ? 'LIKED' : 'THINKING', roomId: bed?.room._id, bedId: bed?.bed._id, note: 'Saw the room' } })
    }
  } catch (error) { failures.push(`lead ${name}: ${error.message}`) }
}
const joining = [['Tanvi Kulkarni', 0, 'WAITING'], ['Sameer Qureshi', 1, 'CONFIRMED'], ['Payal Chawla', 2, 'CONFIRMED'], ['Naveen Reddy', 0, 'MOVED_IN'], ['Ira Thomas', 1, 'MOVED_IN']]
const used = new Set()
for (const [n, [name, p, plan]] of joining.entries()) {
  try {
    const slot = empty.find((e) => e.property._id.equals(properties[p]._id) && !used.has(String(e.bed._id)))
    used.add(String(slot.bed._id))
    const moving = plan === 'MOVED_IN'
    const booking = await createBooking({ user: owner, data: { propertyId: slot.property._id, name, phone: `70000${String(30000 + n)}`, gender: n % 2 ? 'MALE' : 'FEMALE', bedId: slot.bed._id, expectedMoveInDate: at(moving ? 0 : 5 + n * 3), monthlyRent: 8500, depositAmount: 8500, ...(plan === 'WAITING' ? {} : { receipt: { amount: 2000, method: 'CASH', receivedOn: today } }) } })
    if (plan === 'WAITING') continue
    await saveBookingDetails({ user: owner, id: booking._id, data: { fatherName: `Ramesh ${name.split(' ')[1]}`, motherName: `Kiran ${name.split(' ')[1]}`, permanentAddress: 'Made-up address, Sample City', idType: 'PAN', idNumber: 'ABCDE1234F' } })
    for (const [kind, image] of [['PHOTO', photoPng(n + 3)], ['ID_FRONT', idPng(n + 3)]]) await addBookingDocument({ user: owner, id: booking._id, kind, file: { buffer: image, mimetype: 'image/png', size: image.length, originalname: `${kind}.png` } })
    if (moving) await moveIn({ user: owner, bookingId: booking._id, data: { bedId: slot.bed._id, moveInDate: at(0), monthlyRent: 8500, dueDay: 5, firstMonthRent: 8500, depositAmount: 8500, tokenAppliesTo: 'RENT', depositNow: { amount: 8500, method: 'CASH' } } })
  } catch (error) { failures.push(`booking ${name}: ${error.message}`) }
}

// ── The newer features, so their screens have something to show ──
const { seedNewFeatures } = await import('./seedDemoNewFeatures.mjs')
await seedNewFeatures({ M, from, owner, managers, properties, residents, today, addDays, png, failures })

// ── Daily running ───────────────────────────────────
// The names paid are made up.
const spend = [['FOOD', 1800, 'Vegetables and milk', 'Sample Vegetable Shop'], ['WATER', 600, 'Water cans', 'Sample Water Supply'], ['CLEANING', 450, 'Cleaning material', 'Sample General Store'], ['MAINTENANCE', 1200, 'Repair work', 'Sample Electrician'], ['ELECTRICITY', 14500, 'Electricity bill', 'Electricity office'], ['INTERNET', 1800, 'Wi-Fi bill', 'Sample Internet Company'], ['SUPPLIES', 900, 'Kitchen supplies', 'Sample General Store']]
for (let back = 0; back < 150; back += 1) {
  for (let k = 0; k < (back % 3 === 0 ? 2 : 1); k += 1) {
    const [category, base, description, paidTo] = spend[category_index(back, k)]
    const property = properties[(back + k) % 3]
    await M.Expense.create({ organization: org._id, property: property._id, category, amount: base + random(Math.round(base / 3)), paymentMethod: pick(['CASH', 'UPI']), expenseDate: at(-back), description, paidTo, recordedBy: (back % 2 ? managers[property._id.equals(properties[2]._id) ? 1 : 0] : staff[(back + k) % 3])._id })
  }
}
function category_index(back, k) { return back % 30 === 3 ? 4 : back % 30 === 9 ? 5 : [0, 1, 2, 3, 6][(back + k) % 5] }

const issues = [['Fan not working', 'ELECTRICAL', 'HIGH', 'OPEN'], ['Tap is leaking', 'PLUMBING', 'MEDIUM', 'IN_PROGRESS'], ['Room not cleaned', 'CLEANING', 'LOW', 'RESOLVED'], ['Wi-Fi is slow', 'WIFI', 'MEDIUM', 'OPEN'], ['AC not cooling', 'AC', 'URGENT', 'OPEN'], ['Cupboard door broken', 'FURNITURE', 'LOW', 'CLOSED'], ['Geyser not heating', 'ELECTRICAL', 'HIGH', 'RESOLVED']]
for (const [n, [title, category, priority, status]] of issues.entries()) {
  const r = residents[n * 7 + 1]
  await M.Complaint.create({ organization: org._id, property: r.property._id, tenant: r.tenant._id, room: r.room._id, bed: r.bed._id, title, description: `${title}. Please look at it.`, category, priority, status, createdBy: n === 0 ? resident._id : staff[0]._id })
}
for (const [n, [title, message]] of [['Water supply', 'Water will be off from 10 AM to 12 PM tomorrow.'], ['Rent reminder', 'Please pay this month’s rent by the 5th.'], ['Sunday special', 'Special dinner this Sunday.']].entries()) {
  for (const property of properties) await M.Announcement.create({ organization: org._id, property: property._id, title, message, audience: 'PROPERTY_TENANTS', status: 'PUBLISHED', publishedAt: new Date(Date.now() - n * 864e5), createdBy: owner._id })
}
for (const [n, status] of ['PENDING', 'APPROVED', 'CHECKED_IN', 'CHECKED_OUT'].entries()) {
  const r = residents[n * 5 + 2]
  await M.GuestPass.create({ organization: org._id, property: r.property._id, tenant: r.tenant._id, visitorName: ['Ravi Kumar', 'Lata Singh', 'Manav Jain', 'Sara Dsouza'][n], visitorPhone: `70000500${n}0`, relation: 'Friend', visitDate: today, status, source: 'STAFF', code: status === 'PENDING' ? null : String(100000 + n * 1111), createdBy: staff[0]._id })
}
// Rent paid early: one taken by a manager, one by the owner.
const { takeAdvance } = await from('services/advanceService.js')
for (const [taker, r, amount] of [[managers[0], residents[0], 20000], [owner, residents[3], 10000]]) {
  try {
    await takeAdvance({ user: taker, data: { tenantId: r.tenant._id, amount, method: 'CASH', note: 'Paid some months ahead' } })
  } catch (error) { failures.push(`advance: ${error.message}`) }
}
for (const [n, [name, designation, salary]] of [['Ramu Kaka', 'Cook', 16000], ['Savita Bai', 'Cleaner', 9000], ['Mahesh Guard', 'Security guard', 14000], ['Kamla Devi', 'Cook', 15000], ['Raju', 'Cleaner', 8500], ['Balwant Singh', 'Security guard', 13500]].entries()) {
  await M.Employee.create({ organization: org._id, property: properties[n % 3]._id, name, phone: `70000${String(40000 + n)}`, designation, salary, joinDate: addDays(today, -200) })
}

fs.writeFileSync(logins, [
  'Test sign-ins for the made-up business on THIS computer only (http://localhost:5183).',
  `Password for all of them: ${password}`,
  '',
  `Owner     ${OWNER_EMAIL}`,
  ...managers.map((m) => `Manager   ${m.email}   (${m.name})`),
  ...staff.map((s) => `Staff     ${s.email}   (${s.name})`),
  'Resident  demo.resident@livana.test',
  'Admin     demo.admin@livana.test   (maintenance login: can view as manager, staff or tenant)',
  '',
  'Remove this test data:  node backend/scripts/seedLocalDemo.mjs --remove',
  '',
].join('\n'), { mode: 0o600 })

const count = async (Model, query = {}) => Model.countDocuments({ organization: org._id, ...query })
print(JSON.stringify({
  properties: await count(M.Property), rooms: await count(M.Room), beds: await count(M.Bed), residents: await count(M.Tenant),
  verifiedDocuments: await count(M.Tenant, { 'kyc.status': 'VERIFIED' }), agreementsSigned: signed, waitingForOwnerSignature: waitingOwner,
  rentDues: await count(M.RentDue), payments: await count(M.Payment), paymentsToVerify: await count(M.Payment, { status: 'PENDING' }),
  expenses: await count(M.Expense), leads: await count(M.Enquiry), bookings: await count(M.Booking), complaints: await count(M.Complaint),
  employees: await count(M.Employee), problems: [...new Set(failures)].slice(0, 8), problemCount: failures.length,
}, null, 1))
await new Promise((resolve) => setTimeout(resolve, 1500))
await mongoose.disconnect()
process.exit(0)
