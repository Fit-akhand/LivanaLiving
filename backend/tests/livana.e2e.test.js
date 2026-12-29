// Over HTTP: setup script -> prices -> booking -> move-in -> price change -> bank details -> resident payment.
// Needs the same throwaway MongoDB replica set as the other end-to-end test. It uses its own database next
// to the one named, and empties it.
//   E2E_MONGO_URI="mongodb://127.0.0.1:27099/livana_e2e?directConnection=true" npm test
// All names, numbers and bank details are made up.
import { after, before, describe, it } from 'node:test'
import assert from 'node:assert/strict'

const given = process.env.E2E_MONGO_URI
const uri = given && (() => { const u = new URL(given); u.pathname = `${u.pathname}_new`; return u.toString() })()
const ACCOUNT = '000011112222'
const BANK = { upiId: 'test.only@invalid', accountName: 'Test Account Only', accountHolderName: 'Test Account Only', accountNumber: ACCOUNT, ifsc: 'TEST0000001', bankName: 'Test Bank' }
const OWNER = { name: 'Test Owner', phone: '9000000101', email: 'owner@livana-e2e.test', password: 'test-password-only' }

describe('Livana Living: setup, prices and payments', { skip: !uri && 'set E2E_MONGO_URI to run' }, () => {
  let server, base, mongoose, M, setup, data
  const who = {}
  const ids = {}
  const logged = []
  const originals = {}

  const call = async (as, method, path, body) => {
    const response = await fetch(`${base}/api${path}`, {
      method,
      headers: { ...(who[as] ? { cookie: `livana_token=${who[as]}` } : {}), ...(body ? { 'content-type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    })
    return { status: response.status, ...(await response.json().catch(() => ({}))) }
  }
  const ok = async (...args) => {
    const result = await call(...args)
    assert.ok(result.status < 300, `${args[1]} ${args[2]} -> ${result.status} ${result.message} ${JSON.stringify(result.errors || '')}`)
    return result.data
  }
  const runSetup = (extra = {}) => setup.setupLivana({ owner: { ...OWNER, ...extra }, properties: data.PROPERTIES, sharing: data.SHARING })

  before(async () => {
    assert.match(new URL(uri).pathname, /e2e/, 'The test database name must contain "e2e".')
    Object.assign(process.env, {
      JWT_SECRET: 'e2e-secret', MONGODB_URI: uri, WHATSAPP_PROVIDER: 'console', SMS_PROVIDER: 'console', EMAIL_PROVIDER: 'console',
      CLOUDINARY_CLOUD_NAME: '', CLOUDINARY_API_KEY: '', CLOUDINARY_API_SECRET: '', DEMO_MODE_ENABLED: '',
    })
    // Keep everything the API prints, to prove bank details never appear in it.
    for (const method of ['log', 'info', 'warn', 'error', 'debug']) {
      originals[method] = console[method]
      console[method] = (...args) => logged.push(args.map((a) => (typeof a === 'string' ? a : JSON.stringify(a) || String(a?.stack || a))).join(' '))
    }
    const { default: app } = await import('../src/app.js')
    mongoose = (await import('mongoose')).default
    await mongoose.connect(uri)
    await mongoose.connection.dropDatabase()
    await Promise.all(Object.values(mongoose.models).map((model) => model.init()))
    const load = async (name) => [name, (await import(`../src/models/${name}.js`)).default]
    M = Object.fromEntries(await Promise.all(['User', 'Organization', 'Property', 'Room', 'Bed', 'Tenant', 'Booking', 'RentPlan', 'RentDue', 'Payment', 'PaymentSettings', 'PaymentSettingsChange', 'PriceChange', 'PropertyManagerAssignment', 'Notification', 'Advance'].map(load)))
    setup = await import('../src/setup/livanaSetup.js')
    data = await import('../src/setup/livanaProperties.js')
    server = app.listen(0)
    await new Promise((resolve) => server.once('listening', resolve))
    base = `http://127.0.0.1:${server.address().port}`
  })

  after(async () => {
    Object.assign(console, originals)
    server?.close()
    await mongoose?.connection.dropDatabase()
    await mongoose?.disconnect()
  })

  it('creates the owner, 3 properties, 33 rooms and 66 beds, and no residents', async () => {
    const first = await runSetup()
    assert.deepEqual([first.ownerCreated, first.properties, first.rooms, first.beds], [true, 3, 33, 66])
    assert.deepEqual(await Promise.all([M.Property, M.Room, M.Bed, M.Tenant, M.User, M.PaymentSettings].map((m) => m.countDocuments())), [3, 33, 66, 0, 1, 0])
    assert.equal(await M.Property.countDocuments({ 'offer.monthlyPrice': { $ne: null } }), 0)
    const org = await M.Organization.findOne()
    assert.equal(org.legalName, 'Livana Living Pvt Ltd')
  })

  it('is safe to run twice and does not undo the owner’s changes', async () => {
    assert.deepEqual((await runSetup()).properties, 0)
    const property = await M.Property.findOne({ name: '226 Satya Niketan' })
    await M.Property.updateOne({ _id: property._id }, { $set: { name: 'Renamed by owner' } })
    const room = await M.Room.findOne({ property: property._id, roomNumber: '303' })
    await M.Room.deleteOne({ _id: room._id })
    await M.Bed.deleteMany({ room: room._id })
    const again = await runSetup()
    assert.deepEqual([again.ownerCreated, again.properties, again.rooms, again.beds], [false, 0, 0, 0])
    assert.deepEqual(await Promise.all([M.Property, M.Room, M.Bed].map((m) => m.countDocuments())), [3, 32, 64])
    await assert.rejects(runSetup({ email: 'someone-else@livana-e2e.test' }), /already exists/)
  })

  it('lets the owner sign in with the chosen password', async () => {
    const response = await fetch(`${base}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ identifier: OWNER.email, password: OWNER.password }) })
    assert.equal(response.status, 200)
    who.owner = /livana_token=([^;]+)/.exec(response.headers.get('set-cookie'))?.[1]
    assert.ok(who.owner)
  })

  it('keeps the guest demo off unless it is switched on', async () => {
    assert.deepEqual((await ok('nobody', 'GET', '/auth/demo')), { enabled: false })
    assert.equal((await call('nobody', 'POST', '/auth/demo', { role: 'OWNER' })).status, 404)
  })

  it('lets the owner add, edit and delete a property, room and bed', async () => {
    const created = await ok('owner', 'POST', '/properties', { name: 'Extra House', type: 'PG', address: '1 Made-up Road', city: 'New Delhi', state: 'Delhi', pincode: '110000' })
    const property = created.property || created
    const room = (await ok('owner', 'POST', '/rooms', { propertyId: property._id, roomNumber: 'X1', floor: 1, type: 'DOUBLE', capacity: 2 }))
    const roomId = (room.room || room)._id
    const bed = await ok('owner', 'POST', `/beds/room/${roomId}`, { bedNumber: 'A' })
    const bedId = (bed.bed || bed)._id
    await ok('owner', 'PUT', `/rooms/${roomId}`, { roomNumber: 'X2' })
    await ok('owner', 'PUT', `/properties/${property._id}`, { name: 'Extra House Two' })
    await ok('owner', 'DELETE', `/beds/${bedId}/permanent`)
    await ok('owner', 'DELETE', `/rooms/${roomId}/permanent`)
    await ok('owner', 'PATCH', `/properties/${property._id}/deactivate`)
  })

  it('lets only the owner change prices', async () => {
    const property = await M.Property.findOne({ name: '200 Vasant Enclave, Vasant Vihar' })
    const rooms = await M.Room.find({ property: property._id }).sort({ roomNumber: 1 })
    const beds = await M.Bed.find({ room: rooms[0]._id }).sort({ bedNumber: 1 })
    Object.assign(ids, { property: String(property._id), room: String(rooms[0]._id), other: String(rooms[1]._id), bed: String(beds[0]._id), org: String(property.organization) })

    const manager = await M.User.create({ name: 'Meena Manager', phone: '9000000102', email: 'manager@livana-e2e.test', role: 'PROPERTY_MANAGER', status: 'ACTIVE', organization: property.organization })
    const { MANAGER_ALLOWED_PERMISSIONS } = await import('../src/constants/managerPermissions.js')
    const owner = await M.User.findOne({ role: 'BUSINESS_OWNER' })
    // An old assignment that still carries the payment-settings right must not help.
    await M.PropertyManagerAssignment.collection.insertOne({ manager: manager._id, property: property._id, assignedBy: owner._id, status: 'ACTIVE', permissions: [...MANAGER_ALLOWED_PERMISSIONS, 'MANAGE_PAYMENT_SETTINGS'] })
    const { generateAccessToken } = await import('../src/utils/token.js')
    who.manager = generateAccessToken(await M.User.findById(manager._id))

    const offer = { monthlyPrice: 15000, deposit: 15000, facilities: ['Food', 'Laundry', 'Wi-Fi'] }
    assert.equal((await call('manager', 'PUT', `/pricing/property/${ids.property}`, offer)).status, 403)
    assert.equal((await call('manager', 'PUT', `/pricing/room/${ids.room}`, offer)).status, 403)
    // The ordinary property and room forms cannot be used to slip a price in.
    await call('manager', 'PUT', `/rooms/${ids.room}`, { floor: 1, offer: { monthlyPrice: 1 } })
    assert.equal((await M.Room.findById(ids.room)).offer.monthlyPrice, null)

    const empty = await ok('manager', 'GET', `/pricing/property/${ids.property}`)
    assert.deepEqual([empty.offer.monthlyPrice, empty.canEdit, empty.history.length], [null, false, 0])

    await ok('owner', 'PUT', `/pricing/property/${ids.property}`, offer)
    const saved = await ok('owner', 'PUT', `/pricing/room/${ids.other}`, { monthlyPrice: 17000, deposit: null, facilities: ['Food', 'Laundry', 'Wi-Fi', 'Air conditioning'] })
    assert.equal(saved.rooms.find((r) => r._id === ids.other).effective.monthlyPrice, 17000)
    assert.equal(saved.rooms.find((r) => r._id === ids.room).effective.monthlyPrice, 15000)
    assert.equal(saved.history.length, 2)
    assert.equal((await call('owner', 'PUT', `/pricing/property/${ids.property}`, { ...offer, monthlyPrice: -5 })).status, 400)
  })

  it('shows price and facilities on the public page, and asks where none is given', async () => {
    const saved = await ok('owner', 'PUT', `/listings/${ids.property}`, { published: true })
    const page = await ok('nobody', 'GET', `/public/stays/${saved.orgSlug}/${saved.listing.slug}`)
    assert.deepEqual(page.offer.price, { min: 15000, max: 17000, missing: false })
    assert.deepEqual(page.offer.facilities, ['Food', 'Laundry', 'Wi-Fi'])
    assert.deepEqual(page.offer.someRooms, ['Air conditioning'])
    const unpriced = await M.Property.findOne({ name: 'B-5 Vasant Enclave' })
    const other = await ok('owner', 'PUT', `/listings/${unpriced._id}`, { published: true })
    const blank = await ok('nobody', 'GET', `/public/stays/${other.orgSlug}/${other.listing.slug}`)
    assert.deepEqual([blank.offer.price.min, blank.offer.deposit.min, blank.offer.facilities], [null, null, []])
    const all = await ok('nobody', 'GET', `/public/stays/${other.orgSlug}`)
    assert.equal(all.properties.find((p) => p.name === 'B-5 Vasant Enclave').rentFrom, null)
  })

  it('fills the listed price into a booking and records a different one', async () => {
    const { todayInIndia } = await import('../src/utils/passRules.js')
    ids.today = todayInIndia()
    const options = await ok('manager', 'GET', `/bookings/beds?propertyId=${ids.property}`)
    assert.equal(options.find((r) => r._id === ids.room).offer.monthlyPrice, 15000)

    const booking = await ok('manager', 'POST', '/bookings', { propertyId: ids.property, name: 'Asha Test', phone: '9000000201', gender: 'FEMALE', roomId: ids.room, bedId: ids.bed, expectedMoveInDate: ids.today })
    assert.deepEqual([booking.monthlyRent, booking.depositAmount, booking.listPrice, booking.priceChanges.length], [15000, 15000, 15000, 0])
    // The lock-in is the whole agreement unless another is given.
    assert.deepEqual([booking.agreementMonths, booking.lockInMonths], [11, 11])
    ids.booking = booking._id

    const changed = await ok('manager', 'PATCH', `/bookings/${booking._id}`, { monthlyRent: 14500 })
    assert.deepEqual(changed.priceChanges.map((c) => [c.field, c.from, c.to, c.listed, c.stage, c.byName]), [['monthlyRent', 15000, 14500, 15000, 'EDIT', 'Meena Manager']])
  })

  it('moves the resident in at the agreed rent', async () => {
    await ok('owner', 'PUT', `/bookings/${ids.booking}/details`, { fatherName: 'Ramesh Test', motherName: 'Sunita Test', permanentAddress: 'Made-up address', idType: 'PAN', idNumber: 'ABCDE1234F' })
    const moved = await ok('owner', 'POST', `/bookings/${ids.booking}/move-in`, { bedId: ids.bed, moveInDate: ids.today, monthlyRent: 14000, firstMonthRent: 14000, dueDay: 5, depositAmount: 15000 })
    ids.tenant = moved.tenantId
    assert.equal((await M.RentPlan.findOne({ tenant: ids.tenant })).monthlyRent, 14000)
    const booking = await M.Booking.findById(ids.booking)
    assert.deepEqual(booking.priceChanges.at(-1).toObject(), { ...booking.priceChanges.at(-1).toObject(), field: 'monthlyRent', from: 14500, to: 14000, stage: 'MOVE_IN' })

    const user = await M.User.create({ name: 'Asha Test', phone: '9000000201', email: 'resident@livana-e2e.test', role: 'TENANT', status: 'ACTIVE', organization: ids.org })
    await M.Tenant.updateOne({ _id: ids.tenant }, { $set: { user: user._id } })
    const { generateAccessToken } = await import('../src/utils/token.js')
    who.resident = generateAccessToken(await M.User.findById(user._id))
  })

  it('shows the resident their rent and their room’s facilities', async () => {
    const home = await ok('resident', 'GET', '/me/dashboard')
    assert.equal(home.rent.monthly, 14000)
    assert.deepEqual(home.offer.facilities, ['Food', 'Laundry', 'Wi-Fi'])
    const stay = await ok('resident', 'GET', '/me/tenancy')
    assert.deepEqual([stay.rent.monthly, stay.deposit, stay.offer.monthlyPrice], [14000, 15000, 15000])
    assert.equal(stay.allocation.room.offer, undefined)
    assert.equal((await call('resident', 'GET', `/pricing/property/${ids.property}`)).status, 403)
  })

  it('does not change a resident’s rent when the price changes, until the owner confirms', async () => {
    await ok('owner', 'PUT', `/pricing/property/${ids.property}`, { monthlyPrice: 16000, deposit: 15000, facilities: ['Food', 'Laundry', 'Wi-Fi'] })
    assert.equal((await M.RentPlan.findOne({ tenant: ids.tenant })).monthlyRent, 14000)
    const billed = await M.RentDue.findOne({ tenant: ids.tenant })

    const rows = await ok('owner', 'GET', `/pricing/property/${ids.property}/residents`)
    assert.deepEqual(rows.map((r) => [r.name, r.currentRent, r.listedPrice]), [['Asha Test', 14000, 16000]])
    const change = { planId: rows[0].planId, currentRent: 14000, newRent: 16000 }
    const path = `/pricing/property/${ids.property}/residents`
    assert.equal((await call('manager', 'POST', path, { confirm: true, changes: [change] })).status, 403)
    assert.equal((await call('owner', 'POST', path, { changes: [change] })).status, 400)
    // A figure that is out of date changes nothing.
    assert.equal((await call('owner', 'POST', path, { confirm: true, changes: [{ ...change, newRent: 15000 }] })).status, 409)
    assert.equal((await M.RentPlan.findOne({ tenant: ids.tenant })).monthlyRent, 14000)

    const done = await ok('owner', 'POST', path, { confirm: true, changes: [change] })
    assert.deepEqual([done.changed, done.residents.length], [1, 0])
    assert.equal((await M.RentPlan.findOne({ tenant: ids.tenant })).monthlyRent, 16000)
    assert.equal((await M.RentDue.findById(billed._id)).amount, billed.amount)
    assert.equal(await M.PriceChange.countDocuments({ kind: 'RESIDENT_RENT', tenant: ids.tenant }), 1)
  })

  it('lets only the owner set the bank details, with checked formats', async () => {
    const path = `/payment-settings/property/${ids.property}`
    assert.equal((await call('manager', 'POST', path, BANK)).status, 403)
    assert.equal((await call('resident', 'POST', path, BANK)).status, 403)
    const bad = await call('owner', 'POST', path, { ...BANK, ifsc: 'NOTANIFSC99' })
    assert.equal(bad.status, 400)
    assert.equal(JSON.stringify(bad).includes('NOTANIFSC99'), false)
    assert.equal((await call('owner', 'POST', path, { upiId: BANK.upiId, accountNumber: ACCOUNT })).status, 400)

    await ok('owner', 'POST', path, BANK)
    assert.equal((await call('manager', 'PUT', path, { accountNumber: '000099998888' })).status, 403)
    assert.equal((await call('manager', 'PATCH', `${path}/disable`)).status, 403)
    assert.equal((await call('manager', 'GET', `${path}/history`)).status, 403)
    const seen = await ok('manager', 'GET', path)
    assert.equal(seen.paymentSettings.accountNumber, ACCOUNT)
  })

  it('keeps a record of changes and can copy details to every property', async () => {
    const path = `/payment-settings/property/${ids.property}`
    await ok('owner', 'PUT', path, { accountNumber: '000033334444', applyToAll: true })
    const { history } = await ok('owner', 'GET', `${path}/history`)
    assert.deepEqual(history[0].changes, [{ field: 'accountNumber', label: 'Account number', from: '••••2222', to: '••••4444' }])
    assert.equal(JSON.stringify(history).includes(ACCOUNT), false)
    assert.equal(await M.PaymentSettings.countDocuments({ accountNumber: '000033334444' }), 3)
    assert.equal(await M.PaymentSettingsChange.countDocuments(), 4)
  })

  it('shows the resident the bank details and accepts a bank transfer for checking', async () => {
    const due = await M.RentDue.findOne({ tenant: ids.tenant })
    const info = await ok('resident', 'GET', `/rent/dues/${due._id}/payment-info`)
    const settings = info.paymentInfo.paymentSettings
    assert.deepEqual(settings.bank, { accountHolderName: 'Test Account Only', accountNumber: '000033334444', ifsc: 'TEST0000001', bankName: 'Test Bank' })
    const sent = await ok('resident', 'POST', '/payments/tenant', { rentDueId: String(due._id), amount: due.amount, method: 'ONLINE', transactionReference: 'testn26333000001', paymentDate: ids.today })
    const payment = await M.Payment.findById((sent.payment || sent)._id)
    assert.deepEqual([payment.method, payment.status, payment.transactionReference], ['ONLINE', 'PENDING', 'TESTN26333000001'])

    await ok('owner', 'POST', `/payments/${payment._id}/verify`)
    assert.match((await M.Payment.findById(payment._id)).receiptNumber, /^LL-\d{4}-\d{6}$/)
  })

  // --- payment photo -------------------------------------------------------------------------------
  // A 1x1 PNG.
  const PHOTO = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64')
  const upload = async (as, path, bytes, type = 'image/png') => {
    const form = new FormData()
    form.append('file', new Blob([bytes], { type }), 'payment.png')
    const response = await fetch(`${base}/api${path}`, { method: 'POST', headers: { cookie: `livana_token=${who[as]}` }, body: form })
    return { status: response.status, ...(await response.json().catch(() => ({}))) }
  }

  it('lets a resident send a payment without a photo, and add one if they like', async () => {
    const first = await M.RentDue.findOne({ tenant: ids.tenant })
    const due = await M.RentDue.create({ organization: first.organization, property: first.property, tenant: first.tenant, allocation: first.allocation, rentPlan: first.rentPlan, billingMonth: '2099-01', dueDate: new Date('2099-01-05'), amount: 100, status: 'PENDING' })
    const sent = await ok('resident', 'POST', '/payments/tenant', { rentDueId: String(due._id), amount: 100, method: 'UPI', transactionReference: '555566667777', paymentDate: ids.today })
    const payment = sent.payment || sent
    ids.photoPayment = payment._id
    assert.deepEqual([payment.hasProof, payment.proof], [false, undefined])
    assert.equal((await call('owner', 'GET', `/payments/${payment._id}/proof`)).status, 404)

    const path = `/payments/${payment._id}/proof`
    assert.equal((await upload('resident', path, Buffer.from('<html>not a picture</html>'))).status, 400)
    assert.equal((await upload('resident', path, Buffer.from('%PDF-1.4 made up'), 'application/pdf')).status, 400)
    assert.equal((await upload('manager', path, PHOTO)).status, 403)
    assert.equal((await upload('resident', path, PHOTO)).status, 201)
    // Replacing it keeps only one stored file.
    assert.equal((await upload('resident', path, PHOTO)).status, 201)
    const StoredFile = (await import('../src/models/StoredFile.js')).default
    assert.equal(await StoredFile.countDocuments(), 1)
  })

  it('shows the photo only to the resident and to staff who see payments', async () => {
    const open = (as) => fetch(`${base}/api/payments/${ids.photoPayment}/proof`, { headers: who[as] ? { cookie: `livana_token=${who[as]}` } : {} })
    for (const as of ['resident', 'owner', 'manager']) {
      const response = await open(as)
      assert.equal(response.status, 200, as)
      assert.equal(response.headers.get('content-type'), 'image/png')
      assert.match(response.headers.get('cache-control'), /private, no-store/)
      assert.ok(Buffer.from(await response.arrayBuffer()).equals(PHOTO))
    }
    assert.equal((await open('nobody')).status, 401)
    const stranger = await M.User.create({ name: 'Other Resident', phone: '9000000202', email: 'other@livana-e2e.test', role: 'TENANT', status: 'ACTIVE', organization: ids.org })
    await M.Tenant.create({ organization: ids.org, property: ids.property, user: stranger._id, name: 'Other Resident', phone: '9000000202', gender: 'FEMALE', moveInDate: new Date() })
    who.stranger = (await import('../src/utils/token.js')).generateAccessToken(await M.User.findById(stranger._id))
    assert.equal((await open('stranger')).status, 404)
    assert.equal((await upload('stranger', `/payments/${ids.photoPayment}/proof`, PHOTO)).status, 404)

    const detail = await ok('owner', 'GET', `/payments/${ids.photoPayment}`)
    const payment = detail.payment || detail
    assert.deepEqual([payment.hasProof, payment.proof, payment.status], [true, undefined, 'PENDING'])
    const history = await ok('resident', 'GET', '/payments/tenant/history')
    const row = history.payments.find((p) => p._id === ids.photoPayment)
    assert.deepEqual([row.hasProof, row.proof], [true, undefined])
  })

  it('does not change the photo once the payment is checked', async () => {
    await ok('owner', 'POST', `/payments/${ids.photoPayment}/verify`)
    assert.equal((await upload('resident', `/payments/${ids.photoPayment}/proof`, PHOTO)).status, 409)
  })

  // --- maintenance login ----------------------------------------------------------------------------
  const ADMIN = { name: 'Admin Test', phone: '9000000190', email: 'admin@livana-e2e.test', password: 'maintenance-pass-1' }
  const jar = {}
  // A browser-like caller: keeps whatever cookies the API sets.
  const admin = async (method, path, body) => {
    const response = await fetch(`${base}/api${path}`, { method, headers: { cookie: Object.entries(jar).map(([k, v]) => `${k}=${v}`).join('; '), ...(body ? { 'content-type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined })
    for (const line of response.headers.getSetCookie()) {
      const [name, value] = line.split(';')[0].split('=')
      if (value) jar[name] = value
      else delete jar[name]
    }
    return { status: response.status, ...(await response.json().catch(() => ({}))) }
  }

  it('creates a maintenance login that the setup script does not mistake for the owner', async () => {
    const { saveSupportAccount } = await import('../src/setup/supportAccount.js')
    await assert.rejects(saveSupportAccount({ ...ADMIN, email: OWNER.email }), /another account/)
    await assert.rejects(saveSupportAccount({ ...ADMIN, phone: OWNER.phone }), /another account/)
    assert.deepEqual(await saveSupportAccount(ADMIN), { created: true })
    const again = await runSetup()
    assert.deepEqual([again.ownerCreated, again.properties], [false, 0])
    const signedIn = await admin('POST', '/auth/login', { identifier: ADMIN.email, password: ADMIN.password })
    assert.equal(signedIn.status, 200)
    // The app learns this from the sign-in answer itself.
    assert.equal(signedIn.data.user.isSupport, true)
    const me = await admin('GET', '/auth/me')
    assert.deepEqual([me.data.user.isSupport, me.data.user.support], [true, null])
  })

  it('lets it see the business but not touch money, prices or accounts', async () => {
    for (const path of ['/dashboard/home', '/properties', `/payment-settings/property/${ids.property}`, `/pricing/property/${ids.property}`]) {
      assert.equal((await admin('GET', path)).status, 200, path)
    }
    const before = await M.PaymentSettings.findOne({ property: ids.property })
    assert.equal((await admin('PUT', `/payment-settings/property/${ids.property}`, { accountNumber: '000099990000' })).status, 403)
    assert.equal((await M.PaymentSettings.findOne({ property: ids.property })).accountNumber, before.accountNumber)
    assert.equal((await admin('PUT', `/pricing/property/${ids.property}`, { monthlyPrice: 1, deposit: 1, facilities: [] })).status, 403)
    const pending = await M.Payment.findOne({ status: 'PENDING' })
    if (pending) assert.equal((await admin('POST', `/payments/${pending._id}/verify`)).status, 403)
    assert.equal((await admin('DELETE', `/rooms/${ids.room}`)).status, 403)
    assert.equal((await admin('PATCH', `/support/access/${ids.room}`, { enabled: true })).status, 403)
    // An ordinary change goes through and is written down.
    assert.equal((await admin('PUT', `/rooms/${ids.room}`, { floor: 1 })).status, 200)
    assert.equal((await call('manager', 'GET', '/support/view')).status, 403)
    assert.equal((await call('owner', 'POST', '/support/view', { userId: ids.room })).status, 403)
  })

  it('can look at a manager’s or resident’s screens without changing anything', async () => {
    const { data } = await admin('GET', '/support/view')
    assert.deepEqual([...new Set(data.people.map((p) => p.role))].sort(), ['PROPERTY_MANAGER', 'TENANT'])
    assert.equal(data.people.some((p) => p.userId === undefined || p.password || p.phone), false)
    const resident = await M.User.findOne({ email: 'resident@livana-e2e.test' })
    assert.equal((await admin('POST', '/support/view', { userId: String(resident._id) })).status, 200)

    const me = (await admin('GET', '/auth/me')).data.user
    assert.deepEqual([me.role, me.name, me.support], ['TENANT', 'Asha Test', { name: 'Admin Test' }])
    assert.equal((await admin('GET', '/me/dashboard')).data.name, 'Asha Test')
    assert.equal((await admin('GET', '/dashboard/home')).status, 403)
    const guests = await M.User.db.collection('guestpasses').countDocuments()
    assert.equal((await admin('POST', '/me/guests', { visitorName: 'X Y', visitorPhone: '9000000998', visitDate: ids.today })).status, 403)
    assert.equal((await admin('POST', '/me/notice', {})).status, 403)
    assert.equal(await M.User.db.collection('guestpasses').countDocuments(), guests)

    assert.equal((await admin('DELETE', '/support/view')).status, 200)
    assert.equal((await admin('GET', '/auth/me')).data.user.isSupport, true)
    // A made-up view cookie, or the owner's account, cannot be viewed.
    jar.livana_view = 'made-up'
    assert.equal((await admin('GET', '/auth/me')).data.user.isSupport, true)
    delete jar.livana_view
    const owner = await M.User.findOne({ email: OWNER.email })
    assert.equal((await admin('POST', '/support/view', { userId: String(owner._id) })).status, 404)
  })

  it('shows the owner what it did, and lets the owner switch it off at once', async () => {
    const { data } = await ok('owner', 'GET', '/support/access').then((d) => ({ data: d }))
    assert.deepEqual(data.accounts.map((a) => [a.email, a.status, a.passwordHash]), [[ADMIN.email, 'ACTIVE', undefined]])
    const actions = new Set(data.activity.map((a) => a.action))
    assert.deepEqual([...actions].sort(), ['CHANGE', 'REFUSED', 'SIGN_IN', 'VIEW_AS'])
    assert.equal(JSON.stringify(data.activity).includes('000099990000'), false)
    assert.equal((await call('manager', 'GET', '/support/access')).status, 403)

    await ok('owner', 'PATCH', `/support/access/${data.accounts[0]._id}`, { enabled: false })
    assert.equal((await admin('GET', '/properties')).status, 401)
    assert.equal((await admin('POST', '/auth/refresh')).status, 401)
    assert.notEqual((await admin('POST', '/auth/login', { identifier: ADMIN.email, password: ADMIN.password })).status, 200)
  })

  // --- guest passes ---------------------------------------------------------------------------------
  it('tells the gate which room the visited resident stays in, and never tells the visitor', async () => {
    const { pass } = await ok('manager', 'POST', '/guest-passes', { tenantId: ids.tenant, visitorName: 'Visitor Test', visitorPhone: '9000000999', relation: 'Friend', visitDate: ids.today })
    ids.pass = pass._id
    const room = await M.Room.findById(ids.room)
    assert.deepEqual(pass.stay, { roomNumber: room.roomNumber, bedNumber: 'A', floor: room.floor })
    const list = await ok('manager', 'GET', '/guest-passes?view=history')
    assert.equal(list.passes.find((p) => p._id === pass._id).stay.roomNumber, room.roomNumber)
    const { signLink } = await import('../src/utils/passRules.js')
    const visitors = await ok('nobody', 'GET', `/public/pass/${signLink('view', pass._id)}`)
    assert.equal(visitors.stay, undefined)
    assert.equal(JSON.stringify(visitors).includes('roomNumber'), false)
  })

  it('keeps guest passes for managers and staff, not the owner', async () => {
    const visit = { tenantId: ids.tenant, visitorName: 'Visitor Two', visitorPhone: '9000000997', visitDate: ids.today }
    for (const as of ['owner', 'resident']) {
      assert.equal((await call(as, 'GET', '/guest-passes')).status, 403, as)
      assert.equal((await call(as, 'POST', '/guest-passes', visit)).status, 403, as)
      assert.equal((await call(as, 'GET', `/guest-passes/gate/${ids.property}`)).status, 403, as)
      assert.equal((await call(as, 'POST', `/guest-passes/${ids.pass}/cancel`)).status, 403, as)
    }
    // With the owner away from the gate, the manager replaces the gate QR code.
    const before = await ok('manager', 'GET', `/guest-passes/gate/${ids.property}`)
    const after = await ok('manager', 'POST', `/guest-passes/gate/${ids.property}/reset`, {})
    assert.notEqual(after.code, before.code)

    // The resident's answer is told to the manager and not to the owner.
    await M.Notification.deleteMany({ type: 'GUEST_DECIDED' })
    await ok('resident', 'POST', `/me/guests/${ids.pass}/decision`, { decision: 'APPROVE' })
    let told = []
    for (let tries = 0; tries < 40 && !told.length; tries += 1) {
      await new Promise((resolve) => setTimeout(resolve, 50))
      told = await M.Notification.find({ type: 'GUEST_DECIDED' }).populate('recipient', 'role').lean()
    }
    const roles = told.map((n) => n.recipient?.role)
    assert.ok(roles.includes('PROPERTY_MANAGER'), roles.join())
    assert.equal(roles.includes('BUSINESS_OWNER'), false)
  })

  // --- reserve online ------------------------------------------------------------------------------
  const person = (extra = {}) => ({ name: 'Riya Test', phone: '9000000301', gender: 'FEMALE', sharing: 'DOUBLE', moveInDate: ids.today, amount: 5000, ...extra })
  const send = (details, utr) => call('nobody', 'POST', `${ids.page}/reserve`, { ...details, utr })

  it('keeps online reservation off until the owner sets it up', async () => {
    const listing = (await ok('owner', 'GET', '/listings')).items.find((i) => i.property._id === ids.property).listing
    const org = await M.Organization.findById(ids.org)
    ids.page = `/public/stays/${org.publicSlug}/${listing.slug}`
    assert.equal((await ok('nobody', 'GET', ids.page)).reserve, null)
    assert.equal((await call('nobody', 'GET', `${ids.page}/reserve`)).status, 404)

    const path = `/listings/${ids.property}`
    const on = { published: true, reserveEnabled: true, reserveAmount: 5000, reserveTerms: 'Made-up rules for the test.' }
    assert.equal((await call('manager', 'PUT', path, on)).status, 403)
    assert.equal((await call('owner', 'PUT', path, { ...on, reserveAmount: null })).status, 400)
    await M.PaymentSettings.updateOne({ property: ids.property }, { $set: { isEnabled: false } })
    assert.equal((await call('owner', 'PUT', path, on)).status, 400)
    await M.PaymentSettings.updateOne({ property: ids.property }, { $set: { isEnabled: true } })
    await ok('owner', 'PUT', path, on)
  })

  it('shows only the amount and UPI ID, never the bank account', async () => {
    const page = await ok('nobody', 'GET', ids.page)
    assert.deepEqual(page.reserve, { amount: 5000 })
    assert.equal(JSON.stringify(page).includes('test.only@invalid'), false)
    const info = await ok('nobody', 'GET', `${ids.page}/reserve`)
    assert.deepEqual([info.amount, info.upi.upiId, info.terms], [5000, 'test.only@invalid', 'Made-up rules for the test.'])
    for (const secret of ['000033334444', 'TEST0000001']) assert.equal(JSON.stringify(info).includes(secret), false)
    ids.open = info.types.find((t) => t.type === 'DOUBLE').open
    assert.ok(ids.open > 1)
  })

  it('refuses bad details before anyone is asked to pay', async () => {
    const check = (extra) => call('nobody', 'POST', `${ids.page}/reserve/check`, person(extra))
    assert.equal((await check()).status, 200)
    assert.equal((await check({ amount: 1 })).status, 409)
    assert.equal((await check({ moveInDate: '2020-01-01' })).status, 400)
    assert.equal((await check({ sharing: 'TRIPLE' })).status, 409)
  })

  it('records a request without holding any bed', async () => {
    const before = await M.Booking.countDocuments()
    const sent = await send(person(), '111122223333')
    assert.equal(sent.status, 201, sent.message)
    ids.link = sent.data.token
    assert.equal(await M.Booking.countDocuments(), before)
    const status = await ok('nobody', 'GET', `/public/reservations/${ids.link}`)
    assert.deepEqual([status.status, status.bed, status.utrEnding, status.phone], ['PENDING', null, '3333', undefined])
    assert.equal((await call('nobody', 'GET', '/public/reservations/not-a-real-link')).status, 404)
    const info = await ok('nobody', 'GET', `${ids.page}/reserve`)
    assert.equal(info.types.find((t) => t.type === 'DOUBLE').open, ids.open - 1)
    // The same payment or the same person cannot ask twice.
    assert.equal((await send(person({ phone: '9000000302' }), '111122223333')).status, 409)
    assert.equal((await send(person(), '444455556666')).status, 409)
  })

  it('takes an optional photo for a waiting request, only through its private link', async () => {
    const StoredFile = (await import('../src/models/StoredFile.js')).default
    const before = await StoredFile.countDocuments()
    const path = `/public/reservations/${ids.link}/proof`
    assert.equal((await ok('nobody', 'GET', `/public/reservations/${ids.link}`)).hasProof, false)
    assert.equal((await upload('nobody', path, Buffer.from('<html>not a picture</html>'))).status, 400)
    assert.equal((await upload('nobody', path, Buffer.from('%PDF-1.4 made up'), 'application/pdf')).status, 400)
    assert.equal((await upload('nobody', '/public/reservations/not-a-real-link/proof', PHOTO)).status, 404)
    assert.equal(await StoredFile.countDocuments(), before)
    assert.equal((await upload('nobody', path, PHOTO)).status, 201)
    assert.equal((await upload('nobody', path, PHOTO)).status, 201)
    assert.equal(await StoredFile.countDocuments(), before + 1)
    const status = await ok('nobody', 'GET', `/public/reservations/${ids.link}`)
    assert.deepEqual([status.hasProof, status.proof], [true, undefined])
  })

  it('lets only someone who may verify money decide', async () => {
    const staff = await M.User.create({ name: 'Sunil Staff', phone: '9000000103', email: 'staff@livana-e2e.test', role: 'STAFF', status: 'ACTIVE', organization: ids.org })
    const StaffAssignment = (await import('../src/models/StaffAssignment.js')).default
    const owner = await M.User.findOne({ role: 'BUSINESS_OWNER' })
    await StaffAssignment.create({ staff: staff._id, property: ids.property, assignedBy: owner._id, designation: 'Caretaker', permissions: ['VIEW_BOOKINGS', 'MANAGE_BOOKINGS', 'COLLECT_RENT'] })
    who.staff = (await import('../src/utils/token.js')).generateAccessToken(await M.User.findById(staff._id))

    const { reservations } = await ok('staff', 'GET', '/reservations')
    assert.deepEqual(reservations.map((r) => [r.name, r.canDecide, r.tokenHash]), [['Riya Test', false, undefined]])
    ids.request = reservations[0]._id
    assert.deepEqual([reservations[0].hasProof, reservations[0].proof], [true, undefined])
    const photo = (as) => fetch(`${base}/api/reservations/${ids.request}/proof`, { headers: who[as] ? { cookie: `livana_token=${who[as]}` } : {} })
    assert.equal((await photo('nobody')).status, 401)
    for (const as of ['staff', 'resident']) assert.equal((await photo(as)).status, 403, as)
    for (const as of ['manager', 'owner']) {
      const response = await photo(as)
      assert.equal(response.status, 200, as)
      assert.ok(Buffer.from(await response.arrayBuffer()).equals(PHOTO))
    }
    ids.freeBed = String((await M.Bed.findOne({ room: ids.other, status: 'AVAILABLE' }))._id)
    const body = { received: true, bedId: ids.freeBed, moveInDate: ids.today }
    assert.equal((await call('staff', 'POST', `/reservations/${ids.request}/approve`, body)).status, 403)
    assert.equal((await call('staff', 'POST', `/reservations/${ids.request}/reject`, { reason: 'No payment' })).status, 403)
    assert.equal((await call('resident', 'GET', '/reservations')).status, 403)
    assert.equal((await call('manager', 'POST', `/reservations/${ids.request}/approve`, { ...body, received: false })).status, 400)
    // A bed that is taken leaves the request waiting.
    assert.equal((await call('manager', 'POST', `/reservations/${ids.request}/approve`, { ...body, bedId: ids.bed })).status, 409)
    const Reservation = (await import('../src/models/Reservation.js')).default
    assert.equal((await Reservation.findById(ids.request)).status, 'PENDING')
  })

  it('holds the bed once the money is checked', async () => {
    const body = { received: true, bedId: ids.freeBed, moveInDate: ids.today }
    const [first, second] = await Promise.all([1, 2].map(() => call('manager', 'POST', `/reservations/${ids.request}/approve`, body)))
    assert.deepEqual([first.status, second.status].sort(), [200, 409])
    const booking = await M.Booking.findById((first.data || second.data).bookingId)
    assert.deepEqual([booking.status, String(booking.bed), booking.amount, booking.monthlyRent], ['CONFIRMED', ids.freeBed, 5000, 17000])
    assert.deepEqual(booking.receipts.map((r) => [r.amount, r.method, r.reference]), [[5000, 'UPI', '111122223333']])
    assert.equal(await M.Booking.countDocuments({ 'receipts.reference': '111122223333' }), 1)
    const options = await ok('manager', 'GET', `/bookings/beds?propertyId=${ids.property}`)
    assert.equal(options.flatMap((r) => r.beds).find((b) => b._id === ids.freeBed).state, 'HELD')
    const status = await ok('nobody', 'GET', `/public/reservations/${ids.link}`)
    assert.equal(status.status, 'APPROVED')
    assert.ok(status.bed.roomNumber && status.bed.bedNumber)
    assert.equal((await upload('nobody', `/public/reservations/${ids.link}/proof`, PHOTO)).status, 409)
    // Once cancelled, the page no longer promises a bed.
    await ok('owner', 'PATCH', `/bookings/${booking._id}/cancel`, { reason: 'Test' })
    assert.equal((await ok('nobody', 'GET', `/public/reservations/${ids.link}`)).bed, null)
  })

  it('tells the person why a request is rejected', async () => {
    const sent = await send(person({ phone: '9000000303', name: 'Neel Test', gender: 'MALE' }), '777788889999')
    assert.equal(sent.status, 201, sent.message)
    const { reservations } = await ok('owner', 'GET', '/reservations')
    await ok('owner', 'POST', `/reservations/${reservations[0]._id}/reject`, { reason: 'Payment not found' })
    const status = await ok('nobody', 'GET', `/public/reservations/${sent.data.token}`)
    assert.deepEqual([status.status, status.reason], ['REJECTED', 'Payment not found'])
    assert.equal((await call('owner', 'POST', `/reservations/${reservations[0]._id}/reject`, { reason: 'Again' })).status, 409)
    // A rejected number may be sent again, for example after a typing mistake.
    assert.equal((await send(person({ phone: '9000000303', name: 'Neel Test', gender: 'MALE' }), '777788889999')).status, 201)
  })

  it('gives bank matching the numbers of recorded money only, to people who verify payments', async () => {
    for (const as of ['owner', 'manager']) {
      const { references } = await ok(as, 'GET', '/payments/recorded-references')
      assert.ok(references.includes('TESTN26333000001'), `${as}: verified payment`)
      assert.ok(references.includes('111122223333'), `${as}: money received on a booking`)
      // Waiting or rejected requests are not recorded money.
      assert.equal(references.includes('777788889999'), false)
    }
    for (const as of ['staff', 'resident', 'nobody']) assert.ok([401, 403].includes((await call(as, 'GET', '/payments/recorded-references')).status), as)
  })

  it('stops taking money when switched off', async () => {
    await ok('owner', 'PUT', `/listings/${ids.property}`, { published: true, reserveEnabled: false })
    assert.equal((await send(person({ phone: '9000000304' }), '123123123123')).status, 404)
    assert.equal((await ok('nobody', 'GET', ids.page)).reserve, null)
  })

  // --- rent paid early ------------------------------------------------------------------------------
  const early = (as, extra = {}) => call(as, 'POST', '/advances', { tenantId: ids.early, amount: 25000, method: 'UPI', reference: '909090909090', ...extra })
  const dueOf = (billingMonth) => M.RentDue.findOne({ tenant: ids.early, billingMonth })

  it('lets only the owner and managers take an advance', async () => {
    const mongo = mongoose.Types.ObjectId
    const tenant = await M.Tenant.create({ organization: ids.org, property: ids.property, name: 'Dev Early', phone: '9000000401', gender: 'MALE', moveInDate: new Date(), status: 'ACTIVE' })
    ids.early = String(tenant._id)
    const plan = await M.RentPlan.create({ organization: ids.org, property: ids.property, tenant: tenant._id, allocation: new mongo(), monthlyRent: 10000, dueDay: 5, startDate: new Date() })
    ids.earlyPlan = String(plan._id)
    for (const as of ['staff', 'resident']) {
      assert.equal((await early(as)).status, 403, as)
      assert.equal((await call(as, 'GET', '/advances')).status, 403, as)
      assert.equal((await call(as, 'GET', `/advances/summary?from=${ids.today}&to=${ids.today}`)).status, 403, as)
    }
    assert.equal((await early('nobody')).status, 401)
    for (const bad of [{ amount: 0 }, { amount: 10.5 }, { method: 'GOLD' }, { receivedOn: '2999-01-01' }]) {
      assert.equal((await early('manager', bad)).status, 400, JSON.stringify(bad))
    }
    assert.equal(await mongoose.connection.collection('advances').countDocuments(), 0)
  })

  it('pays unpaid rent from the advance, leaving rent already reported by the resident', async () => {
    await ok('owner', 'POST', `/rent/plans/${ids.earlyPlan}/due`, { billingMonth: '2031-01' })
    const first = await dueOf('2031-01')
    const manager = await M.User.findOne({ role: 'PROPERTY_MANAGER' })
    const waiting = await M.Payment.create({ organization: ids.org, property: ids.property, tenant: ids.early, rentDue: first._id, amount: 4000, method: 'CASH', paymentDate: new Date(), recordedBy: manager._id })
    await M.Notification.deleteMany({ title: 'Advance taken' })

    const taken = await early('manager')
    assert.equal(taken.status, 201, taken.message)
    assert.deepEqual([taken.data.usedNow, taken.data.advance.balance, taken.data.advance.takenBy.byName, taken.data.advance.takenBy.byRole], [6000, 19000, 'Meena Manager', 'PROPERTY_MANAGER'])
    assert.match(taken.data.advance.receiptNumber, /^LL-\d{4}-\d{6}$/)
    assert.deepEqual([(await dueOf('2031-01')).paidAmount, (await dueOf('2031-01')).status], [6000, 'PARTIAL'])
    const rent = await M.Payment.findOne({ advance: taken.data.advance._id })
    assert.deepEqual([rent.amount, rent.status, rent.method, rent.transactionReference], [6000, 'VERIFIED', 'UPI', null])
    // Another resident cannot use the same transaction number (the same resident can).
    const other = await M.Tenant.create({ organization: ids.org, property: ids.property, name: 'Other Early', phone: '9000000409', gender: 'MALE', moveInDate: new Date(), status: 'ACTIVE' })
    assert.equal((await early('owner', { tenantId: String(other._id) })).status, 409)
    // The owner is told about money a manager takes.
    for (let tries = 0; tries < 40 && !(await M.Notification.exists({ title: 'Advance taken' })); tries += 1) await new Promise((resolve) => setTimeout(resolve, 50))
    assert.ok(await M.Notification.exists({ title: 'Advance taken' }))

    // A rejected payment opens that rent again, and the advance takes it.
    await ok('manager', 'POST', `/payments/${waiting._id}/reject`, { notes: 'Not received' })
    assert.equal((await dueOf('2031-01')).status, 'PAID')
    assert.equal((await M.Payment.countDocuments({ rentDue: first._id, status: 'VERIFIED' })), 2)
  })

  it('pays each new month by itself until the advance is used up', async () => {
    const created = await ok('owner', 'POST', `/rent/plans/${ids.earlyPlan}/due`, { billingMonth: '2031-02' })
    assert.equal((await dueOf('2031-02')).status, 'PAID')
    assert.ok(JSON.stringify(created).includes('PAID'))
    await ok('owner', 'POST', '/rent/dues/generate', { billingMonth: '2031-03', propertyId: ids.property })
    assert.deepEqual([(await dueOf('2031-03')).paidAmount, (await dueOf('2031-03')).status], [5000, 'PARTIAL'])
    const { advances, balance } = await ok('owner', 'GET', `/advances?tenantId=${ids.early}`)
    assert.deepEqual([balance, advances[0].used, advances[0].applied.map((x) => [x.billingMonth, x.amount])], [0, 25000, [['2031-01', 6000], ['2031-01', 4000], ['2031-02', 10000], ['2031-03', 5000]]])
  })

  it('gives back only what is left, and lets the owner or a manager cancel a wrong entry', async () => {
    const second = (await early('owner', { amount: 8000, method: 'CASH', reference: undefined })).data.advance
    assert.deepEqual([second.used, second.balance, second.takenBy.byRole], [5000, 3000, 'BUSINESS_OWNER'])
    const back = (amount) => call('manager', 'POST', `/advances/${second._id}/return`, { amount, method: 'CASH' })
    assert.equal((await back(4000)).status, 409)
    const [a, b] = await Promise.all([back(3000), back(3000)])
    assert.deepEqual([a.status, b.status].sort(), [200, 409])
    assert.equal((await call('owner', 'POST', `/advances/${second._id}/cancel`, { reason: 'Wrong' })).status, 409)

    const wrong = (await early('manager', { amount: 1000, method: 'CASH', reference: undefined })).data.advance
    assert.equal((await call('staff', 'POST', `/advances/${wrong._id}/cancel`, { reason: 'Typed twice' })).status, 403)
    const cancelled = await ok('manager', 'POST', `/advances/${wrong._id}/cancel`, { reason: 'Typed twice' })
    assert.deepEqual([cancelled.advance.status, cancelled.advance.balance, cancelled.advance.cancelled.reason], ['CANCELLED', 0, 'Typed twice'])
    assert.equal((await call('owner', 'POST', `/advances/${wrong._id}/return`, { amount: 1, method: 'CASH' })).status, 409)

    const sum = await ok('manager', 'GET', `/advances/summary?from=${ids.today}&to=${ids.today}&propertyId=${ids.property}`)
    assert.deepEqual([sum.taken, sum.count, sum.used, sum.returned, sum.heldNow], [33000, 2, 30000, 3000, 0])
    assert.deepEqual(sum.byPerson.map((p) => [p.name, p.total]), [['Meena Manager', 25000], ['Test Owner', 8000]])
    const elsewhere = await M.Property.findOne({ name: 'B-5 Vasant Enclave' })
    assert.equal((await call('manager', 'GET', `/advances?propertyId=${elsewhere._id}`)).status, 403)
  })

  it('never uses the same advance twice, and shows the resident their own', async () => {
    const { applyAdvances } = await import('../src/services/advanceService.js')
    await ok('owner', 'POST', '/advances', { tenantId: ids.tenant, amount: 500, method: 'CASH' })
    const mine = await ok('resident', 'GET', '/me/advances')
    assert.deepEqual(mine.advances.map((a) => [a.amount, a.takenByName, a.note]), [[500, 'Test Owner', undefined]])
    assert.equal(JSON.stringify(mine).includes('Dev Early'), false)

    await ok('owner', 'POST', `/rent/plans/${ids.earlyPlan}/due`, { billingMonth: '2031-04' })
    await M.Advance.create({ organization: ids.org, property: ids.property, tenant: ids.early, amount: 15000, balance: 15000, method: 'CASH', receivedOn: ids.today, receiptNumber: 'LL-TEST', takenBy: { by: (await M.User.findOne({ role: 'BUSINESS_OWNER' }))._id } })
    await Promise.all([1, 2, 3].map(() => applyAdvances(ids.org, ids.early)))
    const due = await dueOf('2031-04')
    const paid = await M.Payment.find({ rentDue: due._id, status: 'VERIFIED' })
    assert.deepEqual([due.paidAmount, paid.reduce((t, p) => t + p.amount, 0), (await M.Advance.findOne({ receiptNumber: 'LL-TEST' })).balance], [10000, 10000, 5000])
  })

  // --- expenses: who, where and how much ------------------------------------------------------------
  it('records who added and changed an expense and where the money went', async () => {
    const StaffAssignment = (await import('../src/models/StaffAssignment.js')).default
    await StaffAssignment.updateOne({ property: ids.property }, { $addToSet: { permissions: { $each: ['VIEW_EXPENSES', 'ADD_EXPENSES', 'EDIT_EXPENSES'] } } })
    const spentBy = (await ok('owner', 'GET', `/expenses/payers?propertyId=${ids.property}`)).people[0].id
    const spend = (as, extra) => ok(as, 'POST', '/expenses', { propertyId: ids.property, category: 'MAINTENANCE', amount: 700, paymentMethod: 'CASH', spentBy, expenseDate: ids.today, ...extra })
    const one = (await spend('staff', { paidTo: 'Sharma Electricals', description: 'Fan repair' })).expense
    await spend('manager', { category: 'FOOD', amount: 300, paidTo: ' sharma  electricals ' })
    await spend('manager', { category: 'WATER', amount: 200 })

    const path = `/expenses/${one._id}`
    await ok('staff', 'PUT', path, { amount: 700, paidTo: 'Sharma Electricals' })
    assert.equal((await ok('owner', 'GET', path)).expense.history.length, 0, 'saving without a change is not a change')
    await ok('manager', 'PUT', path, { amount: 900, description: 'Fan and switch repair' })
    const changed = (await ok('owner', 'GET', path)).expense
    assert.deepEqual([changed.recordedBy.name, changed.updatedBy.name, changed.updatedBy.role], ['Sunil Staff', 'Meena Manager', 'PROPERTY_MANAGER'])
    assert.deepEqual(changed.history.map((h) => [h.byName, h.changes.map((c) => [c.field, c.from, c.to])]), [['Meena Manager', [['amount', 700, 900], ['description', 'Fan repair', 'Fan and switch repair']]]])

    const sum = await ok('owner', 'GET', `/expenses/summary?from=${ids.today}&to=${ids.today}`)
    assert.equal(sum.total, 1400)
    assert.deepEqual(sum.byPaidTo.map((r) => [r.name?.toLowerCase() || null, r.total]), [['sharma electricals', 1200], [null, 200]])
    assert.deepEqual(sum.byPerson.map((r) => [r.name, r.total]), [['Sunil Staff', 900], ['Meena Manager', 500]])
    assert.deepEqual([sum.byProperty.length, sum.byProperty[0].total, sum.byProperty[0].categories.map((c) => [c.category, c.total])], [1, 1400, [['MAINTENANCE', 900], ['FOOD', 300], ['WATER', 200]]])
    for (const bad of [`from=${ids.today}`, 'from=2031-02-02&to=2031-02-01']) assert.equal((await call('owner', 'GET', `/expenses/summary?${bad}`)).status, 400, bad)

    // A salary was worked out elsewhere: its amount stays.
    await mongoose.connection.collection('payrolls').insertOne({ expense: new mongoose.Types.ObjectId(one._id), organization: new mongoose.Types.ObjectId(ids.org) })
    assert.equal((await call('owner', 'PUT', path, { amount: 1 })).status, 409)
    assert.equal((await call('owner', 'PUT', path, { paidTo: 'Sunil' })).status, 200)
  })

  // --- resident papers, picture and renewal ----------------------------------------------------------
  const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64')
  const send_ = async (as, path, bytes = PNG, fields = {}, type = 'image/png') => {
    const form = new FormData()
    for (const [key, value] of Object.entries(fields)) form.append(key, value)
    form.append('file', new Blob([bytes], { type }), 'picture.png')
    const response = await fetch(`${base}/api${path}`, { method: 'POST', headers: who[as] ? { cookie: `livana_token=${who[as]}` } : {}, body: form })
    return { status: response.status, ...(await response.json().catch(() => ({}))) }
  }
  const fileOf = (as, path) => fetch(`${base}/api${path}`, { headers: who[as] ? { cookie: `livana_token=${who[as]}` } : {} })

  it('lets a resident see the photo and ID but not add, replace or remove them', async () => {
    for (const kind of ['PHOTO', 'ID_FRONT']) assert.equal((await send_('manager', `/tenants/${ids.tenant}/kyc/documents`, PNG, { kind })).status, 201, kind)
    const { kyc } = await ok('resident', 'GET', '/me/profile')
    assert.deepEqual(kyc.documents.map((d) => d.kind).sort(), ['ID_FRONT', 'PHOTO'])
    for (const doc of kyc.documents) {
      assert.equal((await fileOf('resident', `/me/kyc/documents/${doc._id}/file`)).status, 200)
      assert.equal((await call('resident', 'DELETE', `/me/kyc/documents/${doc._id}`)).status, 403)
    }
    for (const kind of ['PHOTO', 'ID_FRONT', 'OTHER']) assert.equal((await send_('resident', '/me/kyc/documents', PNG, { kind })).status, 403, kind)
    // The private link is the same person, so the same rule.
    const { url } = await ok('manager', 'POST', `/tenants/${ids.tenant}/link`, {})
    const token = url.split('/r/')[1]
    assert.equal((await send_('nobody', `/public/resident/${token}/kyc/documents`, PNG, { kind: 'PHOTO' })).status, 403)
    assert.equal((await call('nobody', 'DELETE', `/public/resident/${token}/kyc/documents/${kyc.documents[0]._id}`)).status, 403)
    assert.equal((await M.Tenant.findById(ids.tenant)).kyc.documents.length, 2)
  })

  it('lets a resident add and change a profile picture without touching their papers', async () => {
    const StoredFile = (await import('../src/models/StoredFile.js')).default
    const papers = (await M.Tenant.findById(ids.tenant)).kyc.documents.map((d) => String(d.fileId))
    assert.equal((await ok('resident', 'GET', '/me/profile-picture')).updatedAt, null)
    assert.equal((await fileOf('resident', '/me/profile-picture/file')).status, 404)
    assert.equal((await send_('resident', '/me/profile-picture', Buffer.from('<html>no picture</html>'))).status, 400)
    assert.equal((await send_('resident', '/me/profile-picture', Buffer.from('%PDF-1.4 made up'), {}, 'application/pdf')).status, 400)
    const before = await StoredFile.countDocuments()
    assert.equal((await send_('resident', '/me/profile-picture')).status, 201)
    const second = Buffer.concat([PNG, Buffer.from('second')])
    assert.equal((await send_('resident', '/me/profile-picture', second)).status, 201)
    assert.equal(await StoredFile.countDocuments(), before + 1, 'the replaced picture is removed')
    assert.ok(Buffer.from(await (await fileOf('resident', '/me/profile-picture/file')).arrayBuffer()).equals(second))
    assert.ok((await ok('resident', 'GET', '/me/profile-picture')).updatedAt)
    for (const as of ['owner', 'manager', 'staff']) assert.equal((await send_(as, '/me/profile-picture')).status, 403, as)
    assert.deepEqual((await M.Tenant.findById(ids.tenant)).kyc.documents.map((d) => String(d.fileId)), papers)
    assert.equal((await ok('manager', 'GET', `/tenants/${ids.tenant}`)).tenant?.profilePicture, undefined)
  })

  it('renews an agreement from only a number of months', async () => {
    const renewal = (as, path, body) => call(as, 'POST', `/tenants/${ids.tenant}/agreement/${path}`, body)
    assert.equal((await renewal('manager', 'renew', { months: 6 })).status, 409, 'nothing signed yet')

    const { terms } = await ok('manager', 'POST', `/tenants/${ids.tenant}/agreement/preview`, {})
    const first = await ok('manager', 'POST', `/tenants/${ids.tenant}/agreement`, { terms })
    const signature = `data:image/png;base64,${'A'.repeat(2000)}`
    await ok('resident', 'POST', `/me/documents/${first._id}/sign`, { signature, name: 'Asha Test', consent: true })
    const done = await ok('manager', 'POST', `/documents/${first._id}/countersign`, { signature, name: 'Meena Manager', consent: true })
    for (const s of done.signatures) assert.ok(Math.abs(Date.now() - new Date(s.signedAt)) < 60000, 'each signature keeps its date and time')

    for (const months of [0, 61, 2.5, '6']) assert.equal((await renewal('manager', 'renewal-preview', { months })).status, 400, String(months))
    assert.equal((await renewal('manager', 'renew', { months: 6, monthlyRent: 1 })).status, 400, 'only the months are taken')
    for (const as of ['resident', 'nobody']) assert.ok([401, 403].includes((await renewal(as, 'renew', { months: 6 })).status), as)

    await M.RentPlan.updateOne({ tenant: ids.tenant }, { monthlyRent: 14750 })
    const { agreementEndDay } = await import('../src/utils/agreementDates.js')
    const { addDays, todayInIndia } = await import('../src/utils/passRules.js')
    const oldEnd = todayInIndia((await M.Tenant.findById(ids.tenant)).agreementEndDate)
    const preview = await ok('manager', 'POST', `/tenants/${ids.tenant}/agreement/renewal-preview`, { months: 6 })
    assert.deepEqual([preview.previousEndDate, preview.terms.startDate, preview.endDate], [oldEnd, addDays(oldEnd, 1), agreementEndDay(addDays(oldEnd, 1), 6)])
    assert.deepEqual([preview.terms.durationMonths, preview.terms.lockInMonths, preview.terms.deposit, preview.terms.noticePeriodDays, preview.terms.roomNumber], [6, 6, terms.deposit, terms.noticePeriodDays, terms.roomNumber])
    assert.deepEqual(preview.changes, [{ field: 'monthlyRent', from: terms.monthlyRent, to: 14750 }])
    assert.deepEqual([preview.gaps, preview.waiting], [[], false])

    const next = await ok('manager', 'POST', `/tenants/${ids.tenant}/agreement/renew`, { months: 6 })
    assert.deepEqual([next.status, next.data.terms.startDate, next.data.terms.monthlyRent, next.signatures.length], ['SENT', addDays(oldEnd, 1), 14750, 0])
    assert.equal((await renewal('manager', 'renew', { months: 6 })).status, 400, 'one at a time')
    // The end date moves only once both have signed.
    assert.equal(todayInIndia((await M.Tenant.findById(ids.tenant)).agreementEndDate), oldEnd)
    await ok('resident', 'POST', `/me/documents/${next._id}/sign`, { signature, name: 'Asha Test', consent: true })
    await ok('manager', 'POST', `/documents/${next._id}/countersign`, { signature, name: 'Meena Manager', consent: true })
    assert.equal(todayInIndia((await M.Tenant.findById(ids.tenant)).agreementEndDate), preview.endDate)
  })

  it('lets a resident ask to stay longer, and the management renew or say no', async () => {
    const mine = () => ok('resident', 'GET', '/me/extension')
    const ask = (body) => call('resident', 'POST', '/me/extension', body)
    const decline = (as, reason = 'Room is needed') => call(as, 'POST', `/tenants/${ids.tenant}/extension/decline`, { reason })
    const asking = async () => (await ok('manager', 'GET', '/agreements/ending')).requests
    const start = await mine()
    assert.deepEqual([start.signed, start.canAsk, start.request], [true, true, null])

    for (const bad of [{}, { months: 0 }, { months: 61 }, { months: 1.5 }, { months: '6' }, { months: 6, monthlyRent: 1 }]) assert.equal((await ask(bad)).status, 400, JSON.stringify(bad))
    for (const as of ['owner', 'manager', 'staff', 'nobody']) assert.ok([401, 403].includes((await call(as, 'POST', '/me/extension', { months: 6 })).status), as)

    await M.Notification.deleteMany({ title: 'Asked to extend the agreement' })
    const endBefore = String((await M.Tenant.findById(ids.tenant)).agreementEndDate)
    assert.equal((await ask({ months: 4, note: 'Exams till summer' })).status, 201)
    assert.equal((await ask({ months: 5 })).status, 409, 'one request at a time')
    // Asking changes nothing about the agreement.
    assert.equal(String((await M.Tenant.findById(ids.tenant)).agreementEndDate), endBefore)
    assert.deepEqual((await asking()).map((r) => [r.tenant.name, r.months, r.note]), [['Asha Test', 4, 'Exams till summer']])
    for (let tries = 0; tries < 40 && !(await M.Notification.exists({ title: 'Asked to extend the agreement' })); tries += 1) await new Promise((resolve) => setTimeout(resolve, 50))
    assert.ok(await M.Notification.exists({ title: 'Asked to extend the agreement' }))

    for (const as of ['resident', 'nobody']) assert.ok([401, 403].includes((await decline(as)).status), as)
    // The same people who may make this resident's agreement may answer: here staff who manage bookings may,
    // and staff without any such right may not.
    const StaffAssignment = (await import('../src/models/StaffAssignment.js')).default
    const rights = (await StaffAssignment.findOne({ property: ids.property })).permissions
    await StaffAssignment.updateOne({ property: ids.property }, { permissions: ['VIEW_BOOKINGS', 'COLLECT_RENT'] })
    assert.equal((await decline('staff')).status, 403)
    await StaffAssignment.updateOne({ property: ids.property }, { permissions: rights })
    assert.equal((await decline('manager', 'no')).status, 400)
    assert.equal((await decline('manager')).status, 200)
    assert.equal((await decline('manager')).status, 409)
    const declined = await mine()
    assert.deepEqual([declined.request.status, declined.request.reason, declined.canAsk, (await asking()).length], ['DECLINED', 'Room is needed', true, 0])

    // Asked again and taken back.
    assert.equal((await ask({ months: 3 })).status, 201)
    assert.equal((await call('resident', 'DELETE', '/me/extension')).status, 200)
    assert.equal((await call('resident', 'DELETE', '/me/extension')).status, 409)
    assert.equal((await mine()).request, null)

    // Renewing answers the request; cancelling that agreement leaves the resident waiting again.
    assert.equal((await ask({ months: 6 })).status, 201)
    const renewal = await ok('manager', 'POST', `/tenants/${ids.tenant}/agreement/renew`, { months: 5 })
    const accepted = await mine()
    assert.deepEqual([accepted.request.status, accepted.request.months, accepted.request.agreedMonths, accepted.toSign, accepted.canAsk], ['ACCEPTED', 6, 5, true, false])
    await ok('manager', 'POST', `/documents/${renewal._id}/cancel`, { reason: 'Wrong length' })
    assert.deepEqual([(await mine()).request.status, (await asking()).length], ['WAITING', 1])

    // Someone leaving cannot ask, and is not listed as asking.
    await M.Tenant.updateOne({ _id: ids.tenant }, { status: 'NOTICE_PERIOD' })
    assert.equal((await asking()).length, 0)
    await M.Tenant.updateOne({ _id: ids.tenant }, { status: 'NOTICE_PERIOD', $unset: { extensionRequest: 1 } })
    assert.equal((await ask({ months: 6 })).status, 409)
    await M.Tenant.updateOne({ _id: ids.tenant }, { status: 'ACTIVE' })
  })

  // --- updates brought over from the older app ---------------------------------------------------------
  const oid = (value) => new mongoose.Types.ObjectId(String(value))
  const mkTenant = async (name, phone) => {
    const tenant = await M.Tenant.create({ organization: ids.org, property: ids.property, name, phone, gender: 'MALE', moveInDate: new Date(), status: 'ACTIVE' })
    const plan = await M.RentPlan.create({ organization: ids.org, property: ids.property, tenant: tenant._id, allocation: oid('aaaaaaaaaaaaaaaaaaaaaaaa'), monthlyRent: 10000, dueDay: 5, startDate: new Date() })
    return { tenant, plan }
  }
  const mkDue = (t, month, extra = {}) => M.RentDue.create({
    organization: ids.org, property: ids.property, tenant: t.tenant._id, allocation: t.plan.allocation, rentPlan: t.plan._id,
    billingMonth: month, dueDate: new Date(`${month}-05T00:00:00`), amount: 10000, paidAmount: 0, status: 'PENDING', ...extra,
  })
  const dueNow = (due) => M.RentDue.findById(due._id)
  const ownerUser = () => M.User.findOne({ role: 'BUSINESS_OWNER' })

  it('changes one resident’s rent and cycle day without touching bills with money on them', async () => {
    const t = await mkTenant('Plan Person', '9000000501')
    const open = await mkDue(t, '2031-05')
    const part = await mkDue(t, '2031-06', { paidAmount: 3000, status: 'PARTIAL' })
    const old = await mkDue(t, '2020-01', { dueDate: new Date('2020-01-05'), status: 'OVERDUE' })
    const path = `/rent/tenant/${t.tenant._id}/plan`
    for (const bad of [{}, { dueDay: 29 }, { dueDay: 0 }, { dueDay: 5.5 }, { monthlyRent: -1 }, { monthlyRent: '12000' }, { surprise: 1 }]) assert.equal((await call('manager', 'PUT', path, bad)).status, 400, JSON.stringify(bad))
    for (const as of ['staff', 'resident', 'nobody']) assert.ok([401, 403].includes((await call(as, 'PUT', path, { monthlyRent: 11000 })).status), as)

    const saved = await ok('manager', 'PUT', path, { monthlyRent: 12000, dueDay: 10 })
    assert.deepEqual([saved.updated, saved.kept], [1, 0])
    const [a, b, c] = await Promise.all([dueNow(open), dueNow(part), dueNow(old)])
    assert.deepEqual([a.amount, a.dueDate.getDate()], [12000, 10])
    assert.deepEqual([b.amount, c.amount], [10000, 10000], 'a part-paid bill and an old bill keep their rent')
    assert.deepEqual([(await M.RentPlan.findById(t.plan._id)).monthlyRent, (await M.RentPlan.findById(t.plan._id)).dueDay], [12000, 10])
    const record = await M.PriceChange.findOne({ tenant: t.tenant._id, kind: 'RESIDENT_RENT' })
    assert.deepEqual([record.before, record.after, record.changedByName], [{ monthlyRent: 10000, dueDay: 5 }, { monthlyRent: 12000, dueDay: 10 }, 'Meena Manager'])
    assert.equal((await ok('owner', 'PUT', path, { monthlyRent: 12000, dueDay: 10 })).updated, 0, 'nothing changed')
  })

  it('makes each resident’s bill on their own cycle day', async () => {
    const { ensureCurrentMonthDues } = await import('../src/jobs/dailyJobs.js')
    const a = await mkTenant('Cycle Early', '9000000502')
    const b = await mkTenant('Cycle Late', '9000000503')
    await M.RentPlan.updateOne({ _id: b.plan._id }, { dueDay: 20 })
    const today = new Date(2032, 2, 10)
    await ensureCurrentMonthDues(ids.org, today, 0)
    assert.deepEqual([await M.RentDue.countDocuments({ tenant: a.tenant._id, billingMonth: '2032-03' }), await M.RentDue.countDocuments({ tenant: b.tenant._id, billingMonth: '2032-03' })], [1, 0])
    // Reminders before the due day need a bill to talk about, so the longest lead is allowed.
    await ensureCurrentMonthDues(ids.org, today, 10)
    assert.equal(await M.RentDue.countDocuments({ tenant: b.tenant._id, billingMonth: '2032-03' }), 1)
    await ensureCurrentMonthDues(ids.org, today, 10)
    assert.equal(await M.RentDue.countDocuments({ tenant: b.tenant._id, billingMonth: '2032-03' }), 1, 'never twice')
  })

  it('counts a month’s rent collected for its bills, and keeps security apart', async () => {
    const { collectionRows, rentCollectedIn, securityReceivedIn } = await import('../src/services/monthlyCollection.js')
    const t = await mkTenant('Collection Person', '9000000504')
    const due = await mkDue(t, '2033-01')
    const by = (await ownerUser())._id
    const pay = (extra) => M.Payment.create({ organization: ids.org, property: ids.property, tenant: t.tenant._id, rentDue: due._id, amount: 6000, method: 'CASH', status: 'VERIFIED', paymentDate: new Date('2032-12-20'), recordedBy: by, verifiedBy: by, ...extra })
    await pay({})
    await pay({ amount: 1000, notes: 'Adjusted from security deposit' })
    await pay({ amount: 500, status: 'PENDING' })
    await pay({ amount: 700, status: 'REJECTED' })
    await mongoose.models.Deposit.create({ organization: ids.org, property: ids.property, tenant: t.tenant._id, amount: 2000, receivedOn: '2033-01-15', method: 'CASH', receipts: [{ amount: 2000, method: 'CASH', receivedOn: '2033-01-15' }] })
    const rows = await collectionRows({ organization: oid(ids.org), propertyIds: [oid(ids.property)], months: ['2032-12', '2033-01'] })
    assert.equal(rentCollectedIn(rows, '2033-01', ids.property), 6000, 'rent paid early counts in its own month; security is not rent')
    assert.equal(securityReceivedIn(rows, '2033-01', ids.property), 2000, 'security received is shown apart')
    assert.equal(rentCollectedIn(rows, '2032-12', ids.property), 0, 'the day the money came does not decide the month')
    const early = await collectionRows({ organization: oid(ids.org), propertyIds: [oid(ids.property)], months: ['2033-01'], until: '2033-01-10' })
    assert.deepEqual([rentCollectedIn(early, '2033-01'), securityReceivedIn(early, '2033-01')], [6000, 0], 'until counts only money in by that day')
  })

  it('lets the owner or a manager fix a wrong payment, and keeps what it was', async () => {
    const t = await mkTenant('Fix Person', '9000000505')
    const d1 = await mkDue(t, '2034-01')
    const d2 = await mkDue(t, '2034-02')
    const by = (await ownerUser())._id
    const base = { organization: ids.org, property: ids.property, tenant: t.tenant._id, recordedBy: by, paymentDate: new Date(), status: 'VERIFIED' }
    const p = await M.Payment.create({ ...base, rentDue: d1._id, amount: 4000, method: 'CASH', receiptNumber: 'LL-FIX-1' })
    await M.RentDue.updateOne({ _id: d1._id }, { paidAmount: 4000, status: 'PARTIAL' })
    const path = `/payments/${p._id}/correct`

    assert.equal((await call('manager', 'PATCH', path, { amount: 6000 })).status, 200)
    assert.equal((await dueNow(d1)).paidAmount, 6000)
    assert.equal((await call('manager', 'PATCH', path, { rentDueId: String(d2._id), method: 'UPI', transactionReference: 'FIXREF000001' })).status, 200)
    assert.deepEqual([(await dueNow(d1)).paidAmount, (await dueNow(d1)).status, (await dueNow(d2)).paidAmount, (await dueNow(d2)).status], [0, 'PENDING', 6000, 'PARTIAL'])
    assert.equal((await call('owner', 'PATCH', path, { billingMonth: '2034-01' })).status, 200)
    assert.deepEqual([(await dueNow(d1)).paidAmount, (await dueNow(d2)).paidAmount], [6000, 0])
    const kept = await M.Payment.findById(p._id)
    assert.deepEqual([kept.corrections.length, kept.corrections[0].before.amount, kept.corrections[0].byName, kept.receiptNumber], [3, 4000, 'Meena Manager', 'LL-FIX-1'])

    // Wrong input and wrong people.
    for (const bad of [{}, { billingMonth: '2034-13' }, { billingMonth: '2034-1' }, { method: 'ONLINE' }, { amount: 0 }, { paymentDate: '2999-01-01' }, { surprise: 1 }]) assert.equal((await call('manager', 'PATCH', path, bad)).status, 400, JSON.stringify(bad))
    assert.equal((await call('manager', 'PATCH', path, { amount: 20000 })).status, 409, 'more than the bill')
    assert.equal((await call('manager', 'PATCH', path, { billingMonth: '2090-01' })).status, 404)
    for (const as of ['staff', 'resident', 'nobody']) assert.ok([401, 403].includes((await call(as, 'PATCH', path, { amount: 5000 })).status), as)

    // Some payments are not fixed this way.
    const odd = [
      { method: 'ONLINE' },
      { method: 'CASH', advance: oid('bbbbbbbbbbbbbbbbbbbbbbbb') },
      { method: 'CASH', notes: 'Adjusted from security deposit' },
      { method: 'CASH', status: 'REJECTED' },
    ]
    for (const extra of odd) {
      const q = await M.Payment.create({ ...base, rentDue: d2._id, amount: 100, ...extra })
      assert.equal((await call('manager', 'PATCH', `/payments/${q._id}/correct`, { amount: 50 })).status, 409, JSON.stringify(extra))
    }
  })

  it('takes an advance for a chosen month, changes it, and takes it back when deleted', async () => {
    const t = await mkTenant('Advance Month', '9000000506')
    const [d8, d9, d10] = [await mkDue(t, '2035-08'), await mkDue(t, '2035-09'), await mkDue(t, '2035-10')]
    const take = (extra = {}) => call('manager', 'POST', '/advances', { tenantId: String(t.tenant._id), amount: 25000, method: 'CASH', forMonth: '2035-09', ...extra })
    assert.equal((await take({ forMonth: '2035-13' })).status, 400)
    assert.equal((await take({ forMonth: '2035-9' })).status, 400)

    const first = (await take()).data.advance
    assert.deepEqual([first.forMonth, first.balance, first.used], ['2035-09', 5000, 20000])
    assert.deepEqual([(await dueNow(d8)).paidAmount, (await dueNow(d9)).paidAmount, (await dueNow(d10)).paidAmount], [0, 10000, 10000], 'an older month is never paid')

    const patch = (id, body, as = 'manager') => call(as, 'PATCH', `/advances/${id}`, body)
    for (const as of ['staff', 'resident']) assert.ok([401, 403].includes((await patch(first._id, { amount: 1000 }, as)).status), as)
    for (const bad of [{}, { forMonth: '2035-13' }, { amount: 0 }, { amount: 1.5 }, { surprise: 1 }]) assert.equal((await patch(first._id, bad)).status, 400, JSON.stringify(bad))

    // A smaller advance: what it paid is taken back, then it pays again.
    assert.equal((await patch(first._id, { amount: 15000 })).status, 200)
    const payments = await M.Payment.find({ advance: first._id }).sort({ createdAt: 1 })
    assert.deepEqual(payments.map((p) => [p.status, p.amount]), [['REJECTED', 10000], ['REJECTED', 10000], ['VERIFIED', 10000], ['VERIFIED', 5000]])
    assert.deepEqual([(await dueNow(d9)).paidAmount, (await dueNow(d10)).paidAmount], [10000, 5000])
    // An earlier month now: it pays that one first.
    assert.equal((await patch(first._id, { forMonth: '2035-08' })).status, 200)
    assert.deepEqual([(await dueNow(d8)).paidAmount, (await dueNow(d9)).paidAmount, (await dueNow(d10)).paidAmount], [10000, 5000, 0])
    const edited = await M.Advance.findById(first._id)
    assert.deepEqual([edited.history.length, edited.history[0].byName, edited.used, edited.balance], [2, 'Meena Manager', 15000, 0])

    // Not below what was already given back.
    const second = (await take({ amount: 3000, forMonth: '2035-12' })).data.advance
    await ok('manager', 'POST', `/advances/${second._id}/return`, { amount: 2000, method: 'CASH' })
    assert.equal((await patch(second._id, { amount: 1000 })).status, 400)

    // Deleting a used advance opens those bills again.
    assert.equal((await call('manager', 'POST', `/advances/${first._id}/cancel`, { reason: 'Entered for the wrong resident' })).status, 200)
    assert.deepEqual([(await dueNow(d8)).paidAmount, (await dueNow(d9)).paidAmount, (await dueNow(d8)).status], [0, 0, 'PENDING'])
    assert.equal((await M.Payment.countDocuments({ advance: first._id, status: 'VERIFIED' })), 0)
    assert.equal((await patch(first._id, { amount: 5000 })).status, 409, 'a cancelled entry cannot be changed')
  })

  it('has the new expense kinds, and asks what type when it is Other', async () => {
    const spentBy = (await ok('manager', 'GET', `/expenses/payers?propertyId=${ids.property}`)).people[0].id
    const make = (extra) => call('manager', 'POST', '/expenses', { propertyId: ids.property, category: 'GAS', amount: 800, paymentMethod: 'CASH', spentBy, expenseDate: ids.today, ...extra })
    for (const category of ['ELECTRICITY', 'WIFI', 'VEGETABLES', 'MILK', 'GAS', 'GROCERY', 'MAINTENANCE', 'CLEANING']) assert.equal((await make({ category })).status, 201, category)
    assert.equal((await make({ category: 'SALARY' })).status, 400, 'a salary names the employee and the month')
    // Older records and the old names still work.
    for (const category of ['INTERNET', 'WATER', 'FOOD', 'SUPPLIES', 'TAX', 'MARKETING']) assert.equal((await make({ category })).status, 201, category)
    assert.equal((await make({ category: 'ROCKETS' })).status, 400)

    assert.equal((await make({ category: 'OTHER' })).status, 400, 'Other needs a type')
    assert.equal((await make({ category: 'OTHER', otherType: '  ' })).status, 400)
    const other = (await make({ category: 'OTHER', otherType: 'Pooja items' })).data.expense
    assert.deepEqual([other.category, other.otherType], ['OTHER', 'Pooja items'])
    assert.equal((await make({ category: 'GAS', otherType: 'ignored' })).data.expense.otherType, null, 'only Other keeps a type')

    const path = `/expenses/${other._id}`
    assert.equal((await call('manager', 'PUT', path, { otherType: '' })).status, 400, 'cannot empty the type of an Other')
    assert.equal((await call('manager', 'PUT', path, { otherType: 'Festival lights' })).status, 200)
    const moved = (await call('manager', 'PUT', path, { category: 'MILK' })).data.expense
    assert.deepEqual([moved.category, moved.otherType], ['MILK', null], 'leaving Other clears the type')
    assert.equal((await call('manager', 'PUT', path, { category: 'OTHER' })).status, 400)
    assert.equal((await call('manager', 'PUT', path, { category: 'OTHER', otherType: 'Repairs' })).status, 200)

    // Money is already spent when it is recorded: no expense dated after today, new or edited.
    const { addDays } = await import('../src/utils/passRules.js')
    const ahead = await make({ expenseDate: addDays(ids.today, 2) })
    assert.equal(ahead.status, 400)
    assert.equal(ahead.message, 'The expense date cannot be after today.')
    assert.equal((await call('manager', 'PUT', path, { expenseDate: addDays(ids.today, 2) })).status, 400, 'nor moved ahead later')
    assert.equal((await make({ expenseDate: addDays(ids.today, -2) })).status, 201, 'an earlier day is fine')
  })

  it('lets everyone change their own name, email, phone and picture, never their role', async () => {
    const Stored = (await import('../src/models/StoredFile.js')).default
    assert.equal((await call('nobody', 'PATCH', '/auth/me', { name: 'Nobody' })).status, 401)
    for (const bad of [{ name: 'A' }, { name: 'X', phone: '9999999999' }, { name: 'Valid Name', role: 'BUSINESS_OWNER' }, { phone: '123' }, { email: 'not-an-email' }, {}]) {
      assert.equal((await call('owner', 'PATCH', '/auth/me', bad)).status, 400, JSON.stringify(bad))
    }
    const before = await M.User.findOne({ role: 'BUSINESS_OWNER' })
    const residentBefore = await M.User.findOne({ role: 'TENANT', email: 'resident@livana-e2e.test' })
    // Cannot take another user's email or mobile number.
    assert.equal((await call('owner', 'PATCH', '/auth/me', { email: residentBefore.email })).status, 409)
    assert.equal((await call('owner', 'PATCH', '/auth/me', { phone: residentBefore.phone })).status, 409)
    assert.equal((await call('owner', 'PATCH', '/auth/me', { name: 'Owner Renamed', email: 'owner-new@livana-e2e.test', phone: '9888877776' })).status, 200)
    const after = await M.User.findOne({ role: 'BUSINESS_OWNER' })
    assert.deepEqual([after.name, after.phone, after.email, after.role], ['Owner Renamed', '9888877776', 'owner-new@livana-e2e.test', before.role])
    await call('owner', 'PATCH', '/auth/me', { name: before.name, email: before.email, phone: before.phone })

    const photo = (as, body = PNG) => send_(as, '/auth/me/photo', body)
    for (const as of ['owner', 'manager', 'staff']) {
      assert.equal((await ok(as, 'GET', '/auth/me/photo/info')).updatedAt, null, as)
      assert.equal((await fileOf(as, '/auth/me/photo')).status, 404, as)
      assert.equal((await photo(as, Buffer.from('<html>no</html>'))).status, 400, as)
      assert.equal((await photo(as)).status, 201, as)
      const second = Buffer.concat([PNG, Buffer.from(as)])
      assert.equal((await photo(as, second)).status, 201, as)
      assert.ok(Buffer.from(await (await fileOf(as, '/auth/me/photo')).arrayBuffer()).equals(second), as)
      assert.ok((await ok(as, 'GET', '/auth/me/photo/info')).updatedAt, as)
      assert.equal((await call(as, 'DELETE', '/auth/me/photo')).status, 200, as)
      assert.equal((await ok(as, 'GET', '/auth/me/photo/info')).updatedAt, null, as)
    }
    assert.equal((await fileOf('nobody', '/auth/me/photo')).status, 401)

    // A resident cannot change their own profile: the team writes the name and number from the ID.
    const nameTry = await call('resident', 'PATCH', '/auth/me', { name: 'Asha Renamed' })
    assert.equal(nameTry.status, 403)
    assert.match(nameTry.message, /taken from your ID/)
    assert.ok((await call('resident', 'PATCH', '/auth/me', { phone: '123456' })).status >= 400)
    assert.ok((await call('resident', 'PATCH', '/auth/me', { phone: '9777766665' })).status >= 400)
    const unchanged = await M.Tenant.findById(ids.tenant)
    const unchangedUser = await M.User.findById(residentBefore._id)
    assert.deepEqual([unchanged.name, unchanged.phone, unchangedUser.name, unchangedUser.phone], ['Asha Test', residentBefore.phone, residentBefore.name, residentBefore.phone])
    const stored = await Stored.countDocuments()
    assert.equal((await photo('resident')).status, 201)
    const both = [(await M.User.findOne({ role: 'TENANT', email: 'resident@livana-e2e.test' }).select('+profilePicture')).profilePicture, (await M.Tenant.findById(ids.tenant).select('+profilePicture')).profilePicture]
    assert.equal(String(both[0].fileId), String(both[1].fileId))
    assert.equal(await Stored.countDocuments(), stored, 'the earlier picture is replaced, not piled up')
    assert.equal((await call('resident', 'DELETE', '/auth/me/photo')).status, 200)
    assert.equal(await Stored.countDocuments(), stored - 1)
    // The resident's own picture is gone; a live photo taken at booking, if there is one, shows again.
    assert.equal((await M.User.findOne({ role: 'TENANT', email: 'resident@livana-e2e.test' }).select('+profilePicture')).profilePicture?.storage, undefined)
  })

  it('gives a resident every manager of their property to call', async () => {
    const first = await ok('resident', 'GET', '/me/dashboard')
    assert.deepEqual([first.contacts.map((c) => c.name), first.contact.name], [['Meena Manager'], 'Meena Manager'])
    const second = await M.User.create({ name: 'Second Manager', phone: '9000000107', role: 'PROPERTY_MANAGER', status: 'ACTIVE', organization: ids.org })
    await M.PropertyManagerAssignment.create({ manager: second._id, property: ids.property, assignedBy: (await ownerUser())._id, permissions: ['VIEW_TENANTS'], status: 'ACTIVE' })
    const suspended = await M.User.create({ name: 'Away Manager', phone: '9000000108', role: 'PROPERTY_MANAGER', status: 'SUSPENDED', organization: ids.org })
    await M.PropertyManagerAssignment.create({ manager: suspended._id, property: ids.property, assignedBy: (await ownerUser())._id, permissions: ['VIEW_TENANTS'], status: 'ACTIVE' })
    const many = await ok('resident', 'GET', '/me/dashboard')
    assert.deepEqual(many.contacts.map((c) => [c.name, c.role]), [['Meena Manager', 'Property manager'], ['Second Manager', 'Property manager']])
    assert.equal(many.contact.name, many.contacts[0].name)
    await M.PropertyManagerAssignment.deleteMany({ manager: { $in: [second._id, suspended._id] } })
    await M.User.deleteMany({ _id: { $in: [second._id, suspended._id] } })
  })

  it('lets the owner save a QR picture that residents see, and never copies it into the record', async () => {
    const png = `data:image/png;base64,${PNG.toString('base64')}`
    const path = `/payment-settings/property/${ids.property}`
    const due = await M.RentDue.findOne({ tenant: ids.tenant })
    const seen = async () => (await ok('resident', 'GET', `/rent/dues/${due._id}/payment-info`)).paymentInfo.paymentSettings

    for (const bad of ['data:text/html;base64,PGI+aGk8L2I+', 'https://example.test/qr.png', `data:image/png;base64,${Buffer.from('not a picture at all').toString('base64')}`, `data:image/png;base64,${Buffer.concat([PNG.subarray(0, 8), Buffer.alloc(420 * 1024)]).toString('base64')}`]) {
      assert.equal((await call('owner', 'PUT', path, { qrImageData: bad })).status, 400, bad.slice(0, 30))
    }
    {
      // A picture just under the limit is accepted (the body is far above the usual request size).
      const big = `data:image/png;base64,${Buffer.concat([PNG.subarray(0, 8), Buffer.alloc(390 * 1024)]).toString('base64')}`
      assert.equal((await call('owner', 'PUT', path, { qrImageData: big })).status, 200)
    }
    assert.equal((await call('manager', 'PUT', path, { qrImageData: png })).status, 403)
    assert.equal((await call('owner', 'PUT', path, { qrImageData: png })).status, 200)

    assert.equal((await ok('owner', 'GET', path)).paymentSettings.qrImageData, png)
    const shown = await seen()
    assert.deepEqual([shown.qrImageUrl, shown.qrImageData], [png, undefined])
    // Saving anything else keeps the picture.
    assert.equal((await call('owner', 'PUT', path, { paymentInstructions: 'Pay at the desk too' })).status, 200)
    assert.equal((await seen()).qrImageUrl, png)
    const change = await M.PaymentSettingsChange.findOne({ 'changes.field': 'qrImageData' }).sort({ createdAt: -1 })
    assert.equal(JSON.stringify(change.toObject()).includes(PNG.toString('base64')), false)
    assert.deepEqual(change.changes.find((c) => c.field === 'qrImageData').to, 'a picture')
    // An empty box takes it away.
    assert.equal((await call('owner', 'PUT', path, { qrImageData: '' })).status, 200)
    assert.notEqual((await seen()).qrImageUrl, png)
  })

  it('moves a resident to another bed in the same property', async () => {
    const free = async () => {
      const beds = await M.Bed.find({ property: ids.property, status: 'AVAILABLE', deletedAt: null })
      const out = []
      for (const bed of beds) if (!(await M.Booking.exists({ bed: bed._id, status: { $in: ['PENDING', 'CONFIRMED'] } }))) out.push(bed)
      return out
    }
    const [target, other] = await free()
    const Allocation = mongoose.models.Allocation
    const current = await Allocation.findOne({ tenant: ids.tenant, status: 'ACTIVE' })
    const shift = (as, body) => call(as, 'POST', '/allocations/shift', body)

    for (const as of ['resident', 'staff', 'nobody']) assert.ok([401, 403].includes((await shift(as, { tenantId: ids.tenant, toBedId: String(target._id) })).status), as)
    for (const bad of [{ tenantId: ids.tenant }, { toBedId: String(target._id) }, { tenantId: 'x', toBedId: String(target._id) }]) assert.equal((await shift('manager', bad)).status, 400, JSON.stringify(bad))
    assert.equal((await shift('manager', { tenantId: ids.tenant, toBedId: String(current.bed) })).status, 400, 'already there')
    assert.equal((await shift('manager', { tenantId: ids.tenant, toBedId: String((await M.Bed.findOne({ property: { $ne: ids.property } }))._id) })).status, 400, 'another property')
    await M.Bed.updateOne({ _id: other._id }, { status: 'OCCUPIED' })
    assert.equal((await shift('manager', { tenantId: ids.tenant, toBedId: String(other._id) })).status, 409, 'taken bed')
    await M.Bed.updateOne({ _id: other._id }, { status: 'AVAILABLE' })

    const moved = await ok('manager', 'POST', '/allocations/shift', { tenantId: ids.tenant, toBedId: String(target._id), note: 'Closer to the stairs' })
    assert.equal(String(moved.allocation.bed), String(target._id))
    assert.deepEqual([(await Allocation.findById(current._id)).status, (await M.Bed.findById(current.bed)).status, (await M.Bed.findById(target._id)).status], ['ENDED', 'AVAILABLE', 'OCCUPIED'])
    assert.equal(await Allocation.countDocuments({ tenant: ids.tenant, status: 'ACTIVE' }), 1)
    assert.equal(String((await M.RentPlan.findOne({ tenant: ids.tenant, status: 'ACTIVE' })).allocation), String(moved.allocation._id))
    // Two moves into the same bed at once: one wins.
    const [x, y] = await Promise.all([1, 2].map(() => shift('manager', { tenantId: ids.tenant, toBedId: String(other._id) })))
    assert.equal([x.status, y.status].filter((s) => s === 200).length, 1)
  })

  it('moves in quickly, leaving the ID and licence details for later', async () => {
    const free = async () => {
      for (const bed of await M.Bed.find({ property: ids.property, status: 'AVAILABLE', deletedAt: null })) if (!(await M.Booking.exists({ bed: bed._id, status: { $in: ['PENDING', 'CONFIRMED'] } }))) return bed
      return null
    }
    const bed = await free()
    const booking = await ok('manager', 'POST', '/bookings', { propertyId: ids.property, name: 'Quick Person', phone: '9000000601', expectedMoveInDate: ids.today })
    const details = { bedId: String(bed._id), moveInDate: ids.today, monthlyRent: 9000, dueDay: 5, firstMonthRent: 9000, depositAmount: 0 }
    const refused = await call('manager', 'POST', `/bookings/${booking._id}/move-in`, details)
    assert.equal(refused.status, 400, 'the usual move-in wants the details')
    const done = await call('manager', 'POST', `/bookings/${booking._id}/move-in`, { ...details, skipDetails: true })
    assert.equal(done.status, 201, done.message)
    const tenant = await M.Tenant.findById(done.data.tenantId)
    assert.deepEqual([tenant.gender, tenant.status, (await M.RentPlan.findOne({ tenant: tenant._id })).monthlyRent], ['OTHER', 'ACTIVE', 9000])
  })

  it('finds rooms with fewer beds than their capacity and adds the missing ones', async () => {
    const { missingBedNames } = await import('../src/services/bedFillService.js')
    assert.deepEqual([missingBedNames(3, ['A', 'B']), missingBedNames(3, ['A', 'C']), missingBedNames(2, ['A', 'B']), missingBedNames(4, [])], [['C'], ['B'], [], ['A', 'B', 'C', 'D']])
    const room = await M.Room.create({ organization: ids.org, property: ids.property, roomNumber: '998', floor: 9, type: 'TRIPLE', capacity: 3, status: 'ACTIVE' })
    for (const bedNumber of ['A', 'B']) await M.Bed.create({ organization: ids.org, property: ids.property, room: room._id, bedNumber, status: 'AVAILABLE' })
    const mapOf = async () => (await ok('owner', 'GET', `/rooms/map?propertyId=${ids.property}`)).properties[0].floors.flatMap((f) => f.rooms).find((r) => r._id === String(room._id))
    assert.deepEqual([(await mapOf()).missingBeds, (await mapOf()).beds.length], [1, 2])
    for (const as of ['staff', 'resident', 'nobody']) assert.ok([401, 403].includes((await call(as, 'POST', `/beds/room/${room._id}/fill`)).status), as)
    assert.deepEqual((await ok('owner', 'POST', `/beds/room/${room._id}/fill`)).added, ['C'])
    assert.equal((await call('owner', 'POST', `/beds/room/${room._id}/fill`)).status, 409)
    assert.deepEqual([(await mapOf()).missingBeds, (await M.Bed.find({ room: room._id }).distinct('bedNumber')).sort()], [0, ['A', 'B', 'C']])

    // A room with no free bed cannot be booked, with or without beds.
    const empty = await M.Room.create({ organization: ids.org, property: ids.property, roomNumber: '997', floor: 9, type: 'DOUBLE', capacity: 2, status: 'ACTIVE' })
    const book = (roomId) => call('manager', 'POST', '/bookings', { propertyId: ids.property, name: 'Room Person', phone: '9000000602', roomId: String(roomId), expectedMoveInDate: ids.today })
    assert.equal((await book(empty._id)).status, 409, 'no beds yet')
    await M.Bed.updateMany({ room: room._id }, { status: 'MAINTENANCE' })
    assert.equal((await book(room._id)).status, 409, 'every bed is out of use')
    await M.Bed.updateOne({ room: room._id, bedNumber: 'A' }, { status: 'AVAILABLE' })
    assert.equal((await book(room._id)).status, 201, 'one free bed is enough')
  })

  it('invites a manager, staff member and resident again, with a new password and the same rights', async () => {
    const { generateAccessToken } = await import('../src/utils/token.js')
    const login = (identifier, password) => fetch(`${base}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ identifier, password }) }).then((r) => r.status)
    const bcrypt = (await import('bcryptjs')).default
    const tokenOf = (link) => link.split('/').pop()

    // Manager (owner only).
    const manager = await M.User.findOne({ email: 'manager@livana-e2e.test' })
    await M.User.updateOne({ _id: manager._id }, { passwordHash: await bcrypt.hash('Old-password-1', 4) })
    assert.equal(await login('manager@livana-e2e.test', 'Old-password-1'), 200)
    assert.ok([401, 403].includes((await call('manager', 'POST', `/managers/${manager._id}/reinvite`)).status))
    const rights = (await M.PropertyManagerAssignment.findOne({ manager: manager._id, status: 'ACTIVE' })).permissions
    const sent = await ok('owner', 'POST', `/managers/${manager._id}/reinvite`)
    const gone = await M.User.findById(manager._id).select('+passwordHash')
    assert.deepEqual([gone.status, gone.passwordHash], ['INVITED', null])
    assert.equal((await call('manager', 'GET', '/auth/me')).status, 401, 'the old sign-in stops')
    assert.equal(await login('manager@livana-e2e.test', 'Old-password-1'), 401, 'the old password is gone')
    const joined = await call('nobody', 'POST', `/managers/invitations/${tokenOf(sent.invitationLink)}/activate`, { password: 'New-password-1', confirmPassword: 'New-password-1' })
    assert.equal(joined.status, 201, joined.message)
    assert.equal(await login('manager@livana-e2e.test', 'New-password-1'), 200)
    assert.equal(await login('manager@livana-e2e.test', 'Old-password-1'), 401)
    assert.equal((await call('nobody', 'POST', `/managers/invitations/${tokenOf(sent.invitationLink)}/activate`, { password: 'Another-pass-1', confirmPassword: 'Another-pass-1' })).status, 400, 'a link works once')
    assert.deepEqual((await M.PropertyManagerAssignment.findOne({ manager: manager._id, status: 'ACTIVE' })).permissions, rights)
    assert.equal(await M.User.countDocuments({ phone: manager.phone }), 1)
    who.manager = generateAccessToken(await M.User.findById(manager._id))

    // Two managers added by phone alone: both can set a password, and neither gets an e-mail field.
    for (const [name, phone] of [['Phone Only One', '9000000781'], ['Phone Only Two', '9000000782']]) {
      const invite = await ok('owner', 'POST', '/managers/invitations', { managerName: name, phone, email: '', propertyId: ids.property, permissions: ['VIEW_TENANTS'] })
      const joined = await call('nobody', 'POST', `/managers/invitations/${tokenOf(invite.invitationLink)}/activate`, { password: 'Phone-only-pass-1', confirmPassword: 'Phone-only-pass-1' })
      assert.equal(joined.status, 201, `${name}: ${joined.message}`)
      const raw = await mongoose.connection.db.collection('users').findOne({ phone })
      assert.equal('email' in raw, false, `${name} has no e-mail field`)
    }

    // Staff sign-ins are no longer used: no new one is made, re-invited or switched on. Existing ones are left alone.
    const staff = await M.User.findOne({ email: 'staff@livana-e2e.test' })
    const retired = 'Staff sign-ins are no longer used. Add the person as an employee, or as a manager if they need to sign in.'
    for (const [as, method, path, body] of [
      ['manager', 'POST', `/staff/${staff._id}/reinvite`],
      ['owner', 'POST', '/staff', { name: 'New Staff', phone: '9000000777', propertyId: ids.property }],
      ['nobody', 'POST', '/staff/invitations/activate', { token: 'x'.repeat(40), password: 'Staff-new-pass-1' }],
      ['owner', 'PATCH', `/staff/${(await mongoose.models.StaffAssignment.findOne({ staff: staff._id }))._id}/status`, { status: 'ACTIVE' }],
    ]) {
      const answer = await call(as, method, path, body)
      assert.deepEqual([answer.status, answer.message], [410, retired], path)
    }
    assert.equal((await call('staff', 'GET', '/auth/me')).status, 200, 'an existing staff sign-in is not touched')

    // A resident whose account is already in use.
    const resident = await M.User.findOne({ email: 'resident@livana-e2e.test' })
    await M.User.updateOne({ _id: resident._id }, { passwordHash: await bcrypt.hash('Res-old-pass-1', 4), status: 'ACTIVE' })
    const invite = await ok('manager', 'POST', `/tenants/${ids.tenant}/invite`)
    assert.equal((await M.User.findById(resident._id)).status, 'INVITED')
    assert.equal((await call('resident', 'GET', '/auth/me')).status, 401)
    const token = new URL(invite.invitationUrl).searchParams.get('token')
    assert.equal((await call('nobody', 'POST', '/tenants/accept-invitation', { token, password: 'Res-new-pass-1' })).status, 200)

    // Any form of the phone number signs in; an edited number moves the sign-in.
    for (const form of ['9000000201', '+91 90000 00201', '+919000000201', '919000000201', '09000000201', '90000-00201']) assert.equal(await login(form, 'Res-new-pass-1'), 200, form)
    assert.equal(await login('9000000201', 'wrong-password'), 401)
    assert.equal((await call('manager', 'PUT', `/tenants/${ids.tenant}`, { phone: '9000000299' })).status, 200)
    assert.equal(await login('+91 9000000299', 'Res-new-pass-1'), 200)
    assert.equal(await login('9000000201', 'Res-new-pass-1'), 401)
    assert.equal((await M.User.findById(resident._id)).phone, '9000000299')
    who.resident = generateAccessToken(await M.User.findById(resident._id))
  })

  it('never writes bank details to the log', async () => {
    const everything = logged.join('\n')
    for (const value of [ACCOUNT, '000033334444', 'TEST0000001', 'test.only@invalid']) assert.equal(everything.includes(value), false, `the log contains ${value}`)
  })
})
