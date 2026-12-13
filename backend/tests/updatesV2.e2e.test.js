// End-to-end HTTP tests for v2 updates:
// - Rent cycle & cycle-aligned agreement end on move-in
// - Move-out notice reason, short-notice tracking, contactEmail, security forfeiture & waiver
// - Resident security adjust requests (apply, withdraw, decline, approve with settlement)
// All names, numbers and addresses are made up.
import { after, before, describe, it } from 'node:test'
import assert from 'node:assert/strict'

const given = process.env.E2E_MONGO_URI
const uri = given && (() => { const u = new URL(given); u.pathname = `${u.pathname}_v2`; return u.toString() })()
const OWNER = { name: 'V2 Test Owner', phone: '9000000801', email: 'owner@livana-v2-e2e.test', password: 'test-password-only' }

describe('Livana Living v2 updates', { skip: !uri && 'set E2E_MONGO_URI to run' }, () => {
  let server, base, mongoose, M, setup, data, generateAccessToken
  const who = {}
  const ids = {}
  const originals = {}

  const call = async (as, method, path, body) => {
    const response = await fetch(`${base}/api${path}`, {
      method,
      headers: {
        ...(who[as] ? { cookie: `livana_token=${who[as]}` } : {}),
        ...(body ? { 'content-type': 'application/json' } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    })
    return { status: response.status, ...(await response.json().catch(() => ({}))) }
  }

  const ok = async (...args) => {
    const result = await call(...args)
    assert.ok(result.status < 300, `${args[1]} ${args[2]} -> ${result.status} ${result.message} ${JSON.stringify(result.errors || '')}`)
    return result.data
  }

  before(async () => {
    assert.match(new URL(uri).pathname, /e2e/, 'The test database name must contain "e2e".')
    Object.assign(process.env, {
      JWT_SECRET: 'e2e-v2-secret',
      MONGODB_URI: uri,
      WHATSAPP_PROVIDER: 'console',
      SMS_PROVIDER: 'console',
      EMAIL_PROVIDER: 'console',
      CLOUDINARY_CLOUD_NAME: '',
      CLOUDINARY_API_KEY: '',
      CLOUDINARY_API_SECRET: '',
    })
    for (const method of ['log', 'info', 'warn', 'error', 'debug']) {
      originals[method] = console[method]
      console[method] = () => {}
    }
    const { default: app } = await import('../src/app.js')
    mongoose = (await import('mongoose')).default
    await mongoose.connect(uri)
    await mongoose.connection.dropDatabase()
    await Promise.all(Object.values(mongoose.models).map((model) => model.init()))
    const load = async (name) => [name, (await import(`../src/models/${name}.js`)).default]
    M = Object.fromEntries(
      await Promise.all(
        [
          'User',
          'ChangeLog',
          'Organization',
          'Property',
          'Room',
          'Bed',
          'Tenant',
          'Booking',
          'Allocation',
          'RentPlan',
          'RentDue',
          'Payment',
          'Deposit',
          'Advance',
          'SecurityAdjustRequest',
          'PropertyManagerAssignment',
          'Notification',
          'PriceChange',
          'NotificationSettings',
          'MessageLog',
        ].map(load)
      )
    )
    setup = await import('../src/setup/livanaSetup.js')
    data = await import('../src/setup/livanaProperties.js')
    generateAccessToken = (await import('../src/utils/token.js')).generateAccessToken
    await setup.setupLivana({ owner: OWNER, properties: data.PROPERTIES, sharing: data.SHARING })

    const owner = await M.User.findOne({ role: 'BUSINESS_OWNER' })
    who.owner = generateAccessToken(owner)

    const property = await M.Property.findOne()
    const rooms = await M.Room.find({ property: property._id }).sort({ roomNumber: 1 })
    const beds = await M.Bed.find({ property: property._id }).sort({ bedNumber: 1 })
    ids.org = String(property.organization)
    ids.property = String(property._id)
    ids.room = String(rooms[0]._id)
    ids.beds = beds.map((b) => String(b._id))

    const manager = await M.User.create({
      name: 'V2 Manager',
      phone: '9000000802',
      email: 'manager@livana-v2-e2e.test',
      role: 'PROPERTY_MANAGER',
      status: 'ACTIVE',
      organization: property.organization,
    })
    const { MANAGER_ALLOWED_PERMISSIONS } = await import('../src/constants/managerPermissions.js')
    await M.PropertyManagerAssignment.create({
      manager: manager._id,
      property: property._id,
      assignedBy: owner._id,
      status: 'ACTIVE',
      permissions: MANAGER_ALLOWED_PERMISSIONS,
    })
    who.manager = generateAccessToken(manager)

    server = app.listen(0)
    await new Promise((resolve) => server.once('listening', resolve))
    base = `http://127.0.0.1:${server.address().port}`
    await ok('owner', 'PUT', `/pricing/property/${ids.property}`, {
      monthlyPrice: 12000,
      deposit: 12000,
      facilities: ['Wi-Fi'],
    })
  })

  after(async () => {
    Object.assign(console, originals)
    server?.close()
    await mongoose?.connection.dropDatabase()
    await mongoose?.disconnect()
  })

  it('derives dueDay from moveInDate when dueDay is omitted, and sets cycle-aligned agreementEndDate', async () => {
    const { todayInIndia, addDays } = await import('../src/utils/passRules.js')
    ids.today = todayInIndia()
    const booking = await ok('owner', 'POST', '/bookings', {
      propertyId: ids.property,
      name: 'Kiran Cycle',
      phone: '9000000810',
      gender: 'MALE',
      roomId: ids.room,
      bedId: ids.beds[0],
      expectedMoveInDate: ids.today,
      agreementMonths: 3,
      lockInMonths: 3,
    })
    await ok('owner', 'PUT', `/bookings/${booking._id}/details`, {
      fatherName: 'Mohan Cycle',
      motherName: 'Geeta Cycle',
      permanentAddress: '10 Test Lane, New Delhi',
      idType: 'PAN',
      idNumber: 'ABCDE9999K',
    })
    const moved = await ok('owner', 'POST', `/bookings/${booking._id}/move-in`, {
      bedId: ids.beds[0],
      moveInDate: ids.today,
      monthlyRent: 12000,
      firstMonthRent: 12000,
      depositAmount: 12000,
      depositNow: { amount: 12000, method: 'UPI', reference: 'UTRSEC000810' },
    })
    ids.tenant1 = moved.tenantId
    const dayNum = Number(ids.today.slice(8, 10))
    const plan = await M.RentPlan.findOne({ tenant: ids.tenant1 })
    assert.equal(plan.dueDay, dayNum <= 14 ? 1 : 15)

    const residentUser = await M.User.create({
      name: 'Kiran Cycle',
      phone: '9000000810',
      email: 'kiran@livana-v2-e2e.test',
      role: 'TENANT',
      status: 'ACTIVE',
      organization: ids.org,
    })
    await M.Tenant.updateOne({ _id: ids.tenant1 }, { $set: { user: residentUser._id } })
    ids.resident1User = residentUser._id
    who.resident1 = generateAccessToken(residentUser)
    ids.shortMoveOut = addDays(ids.today, 10)
  })

  it('returns contactEmail (falling back to owner, then org email) and agreementEndDate on /me/tenancy', async () => {
    const first = await ok('resident1', 'GET', '/me/tenancy')
    assert.equal(first.contactEmail, OWNER.email)
    assert.ok(first.agreementEndDate, 'agreementEndDate should be returned')

    await ok('owner', 'PATCH', '/auth/organization', { email: 'desk@livana-v2-e2e.test' })
    const second = await ok('resident1', 'GET', '/me/tenancy')
    assert.equal(second.contactEmail, 'desk@livana-v2-e2e.test')
  })

  it('requires a reason (5-300 chars) on /me/notice and records noticeShortDays', async () => {
    assert.equal((await call('resident1', 'POST', '/me/notice', { expectedMoveOutDate: ids.shortMoveOut })).status, 400)
    assert.equal((await call('resident1', 'POST', '/me/notice', { expectedMoveOutDate: ids.shortMoveOut, reason: 'Job' })).status, 400)

    const res = await ok('resident1', 'POST', '/me/notice', {
      expectedMoveOutDate: ids.shortMoveOut,
      reason: 'Shifting office to another city next week.',
    })
    assert.ok(res.shortNotice)
    assert.ok(res.shortBy > 0)
    const tenant = await M.Tenant.findById(ids.tenant1)
    assert.equal(tenant.noticeShortDays, res.shortBy)
  })

  it('forfeits security on short notice, supports SecurityAdjustRequest workflow, and lets manager waive forfeiture', async () => {
    // Preview shows full forfeiture by default when noticeShortDays > 0
    const preview = await ok('manager', 'GET', `/deposits/tenant/${ids.tenant1}/preview`)
    assert.equal(preview.forfeit, true)
    assert.equal(preview.forfeited, 12000)
    assert.equal(preview.refundAmount, 0)

    // Preview with keepSecurity=true returns security minus unpaid rent
    const waivedPreview = await ok('manager', 'GET', `/deposits/tenant/${ids.tenant1}/preview?keepSecurity=true`)
    assert.equal(waivedPreview.forfeit, false)
    assert.equal(waivedPreview.forfeited, 0)

    // Resident applies to adjust security, withdraws, re-applies, gets declined, re-applies, and gets approved with waiver
    const applied1 = await ok('resident1', 'POST', '/me/security-adjust', { note: 'Please adjust my security against dues.' })
    assert.equal(applied1.request.status, 'WAITING')
    // Cannot open two requests at once
    assert.equal((await call('resident1', 'POST', '/me/security-adjust', { note: 'Second duplicate' })).status, 409)

    const withdrawn = await ok('resident1', 'POST', `/me/security-adjust/${applied1.request._id}/withdraw`)
    assert.equal(withdrawn.request.status, 'WITHDRAWN')

    const applied2 = await ok('resident1', 'POST', '/me/security-adjust', { note: 'Applying again after checking dates.' })
    const list = await ok('manager', 'GET', `/deposits/adjust-requests?propertyId=${ids.property}`)
    assert.equal(list.requests.length, 1)

    // Decline requires a reason
    assert.equal((await call('manager', 'POST', `/deposits/adjust-requests/${applied2.request._id}/decline`, {})).status, 400)
    const declined = await ok('manager', 'POST', `/deposits/adjust-requests/${applied2.request._id}/decline`, {
      reason: 'Room inspection still pending before approval.',
    })
    assert.equal(declined.request.status, 'DECLINED')
    assert.equal(await M.Notification.countDocuments({ recipient: ids.resident1User, type: 'SECURITY_ADJUST_DECLINED' }), 1)

    // Re-apply and approve with keepSecurity=true (waive short-notice forfeiture)
    const applied3 = await ok('resident1', 'POST', '/me/security-adjust', { note: 'Inspection done, please settle.' })
    const approved = await ok('manager', 'POST', `/deposits/adjust-requests/${applied3.request._id}/approve`, {
      keepSecurity: true,
      refundMethod: 'UPI',
    })
    assert.equal(approved.request.status, 'APPROVED')
    assert.equal(approved.deposit.settlement.forfeited, 0)
    assert.equal(await M.Notification.countDocuments({ recipient: ids.resident1User, type: 'SECURITY_ADJUST_APPROVED' }), 1)
  })

  // --- Section 3: Add existing resident from the room map ---
  const PHOTO = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64')
  const uploadProof = async (as, path, bytes) => {
    const form = new FormData()
    form.append('kind', 'PROOF')
    form.append('file', new Blob([bytes], { type: 'image/png' }), 'receipt.png')
    const response = await fetch(`${base}/api${path}`, {
      method: 'POST',
      headers: { cookie: `livana_token=${who[as]}` },
      body: form,
    })
    return { status: response.status, ...(await response.json().catch(() => ({}))) }
  }

  it('adds an existing resident without an agreement and creates unpaid monthly bills up to this month', async () => {
    const [cy, cm] = ids.today.slice(0, 7).split('-').map(Number)
    const prevDate = new Date(Date.UTC(cy, cm - 3, 18)) // 2 months back, day 18 -> cycle 15 to 20
    const prevMonth = prevDate.toISOString().slice(0, 7)
    const shiftDay = prevDate.toISOString().slice(0, 10)

    const map = await ok('manager', 'GET', `/rooms/map?propertyId=${ids.property}`)
    assert.equal(map.properties[0].canAddResidents, true)

    const added = await ok('manager', 'POST', '/allocations/existing', {
      bedId: ids.beds[1],
      name: 'Rohan Unpaid',
      phone: '9000000811',
      gender: 'MALE',
      moveInDate: shiftDay,
      monthlyRent: 10000,
      makeAgreement: false,
      security: { amount: 10000, receivedOn: shiftDay, method: 'CASH' },
      rent: { mode: 'UNPAID', fromMonth: prevMonth },
    })
    assert.equal(added.dueDay, 15)
    assert.equal(added.cycle, '15 to 20')
    assert.equal(added.duesCreated, 3)
    assert.equal(added.nextPath, `/tenants/${added.tenantId}/onboarding`)

    const dues = await M.RentDue.find({ tenant: added.tenantId }).sort({ billingMonth: 1 })
    assert.equal(dues.length, 3)
    assert.ok(dues.every((d) => d.status === 'PENDING' && d.paidAmount === 0))
  })

  it('adds an existing resident with an agreement, shares multi-month paid rent, and saves security & rent proof photos', async () => {
    const [cy, cm] = ids.today.slice(0, 7).split('-').map(Number)
    const prevDate = new Date(Date.UTC(cy, cm - 2, 5)) // 1 month back, day 5 -> cycle 1 to 7
    const prevMonth = prevDate.toISOString().slice(0, 7)
    const shiftDay = prevDate.toISOString().slice(0, 10)

    // Refuses makeAgreement=true when agreement details are missing
    assert.equal(
      (
        await call('manager', 'POST', '/allocations/existing', {
          bedId: ids.beds[2],
          name: 'Priya Paid',
          phone: '9000000812',
          gender: 'FEMALE',
          moveInDate: shiftDay,
          monthlyRent: 11000,
          makeAgreement: true,
          rent: { mode: 'PAID', fromMonth: prevMonth, amount: 11000, paymentDate: shiftDay, method: 'CASH' },
        })
      ).status,
      400
    )

    // Refuses more than the months up to now plus 12 months of advance (22000 + 132000 = 154000)
    assert.equal(
      (
        await call('manager', 'POST', '/allocations/existing', {
          bedId: ids.beds[2],
          name: 'Priya Paid',
          phone: '9000000812',
          gender: 'FEMALE',
          moveInDate: shiftDay,
          monthlyRent: 11000,
          makeAgreement: false,
          rent: { mode: 'PAID', fromMonth: prevMonth, amount: 160000, paymentDate: shiftDay, method: 'CASH' },
        })
      ).status,
      400
    )

    // Same UTR used for both security and multi-month rent (16000 -> 11000 + 5000)
    const added = await ok('manager', 'POST', '/allocations/existing', {
      bedId: ids.beds[2],
      name: 'Priya Paid',
      phone: '9000000812',
      gender: 'FEMALE',
      moveInDate: shiftDay,
      monthlyRent: 11000,
      makeAgreement: true,
      agreement: {
        fatherName: 'Suresh Paid',
        motherName: 'Kavita Paid',
        permanentAddress: '22 Green Park, New Delhi',
        idType: 'AADHAAR',
        idNumber: '8877',
        agreementMonths: 6,
        lockInMonths: 3,
      },
      security: {
        amount: 11000,
        receivedOn: shiftDay,
        method: 'UPI',
        reference: 'UTREXIST812',
      },
      rent: {
        mode: 'PAID',
        fromMonth: prevMonth,
        amount: 16000,
        paymentDate: shiftDay,
        method: 'UPI',
        reference: 'UTREXIST812',
      },
    })
    assert.equal(added.dueDay, 1)
    assert.equal(added.nextPath, `/tenants/${added.tenantId}/sign`)
    assert.equal(added.paymentIds.length, 2)
    assert.equal(added.paymentsVerified, 2)

    const dues = await M.RentDue.find({ tenant: added.tenantId }).sort({ billingMonth: 1 })
    assert.deepEqual(
      dues.map((d) => [d.paidAmount, d.status]),
      [
        [11000, 'PAID'],
        [5000, 'PARTIAL'],
      ]
    )

    // Upload security proof and rent proof
    assert.equal((await uploadProof('manager', `/deposits/${added.depositId}/proof`, PHOTO)).status, 201)
    const getSecProof = await fetch(`${base}/api/deposits/${added.depositId}/proof`, {
      headers: { cookie: `livana_token=${who.manager}` },
    })
    assert.equal(getSecProof.status, 200)

    assert.equal(
      (await uploadProof('manager', `/allocations/existing/payments/${added.paymentIds[0]}/proof`, PHOTO)).status,
      201
    )
    const getPayProof = await fetch(`${base}/api/payments/${added.paymentIds[0]}/proof`, {
      headers: { cookie: `livana_token=${who.manager}` },
    })
    assert.equal(getPayProof.status, 200)
  })

  it('shares one amount over unpaid months, allows the same UTR for the same resident only, and sums it up', async () => {
    const rohan = await M.Tenant.findOne({ name: 'Rohan Unpaid' })
    const priya = await M.Tenant.findOne({ name: 'Priya Paid' })
    const body = { tenantId: String(rohan._id), amount: 15000, method: 'UPI', transactionReference: 'UTRMANY1', paymentDate: ids.today, verify: true }

    assert.equal((await call('manager', 'POST', '/payments/collect-many', { ...body, amount: 99000 })).status, 400)
    const made = await ok('manager', 'POST', '/payments/collect-many', body)
    assert.deepEqual(made.shares.map((x) => x.amount), [10000, 5000])
    assert.equal(new Set(made.payments.map((p) => p.receiptNumber)).size, 2)

    // The same resident may use the number again; another resident may not.
    await ok('manager', 'POST', '/payments/collect-many', { ...body, amount: 1000 })
    const other = await call('manager', 'POST', '/payments/collect-many', { ...body, tenantId: String(priya._id), amount: 1000 })
    assert.equal(other.status, 409)
    assert.equal(await M.Payment.countDocuments({ tenant: priya._id, transactionReference: 'UTRMANY1' }), 0)

    const summary = await ok('owner', 'GET', '/payments/utr?reference=UTRMANY1')
    assert.equal(summary.total, 16000)
    assert.equal(summary.parts.length, 3)
  })

  it('needs a note for a discount, never goes below what is paid, and can use the security for rent', async () => {
    const rohan = await M.Tenant.findOne({ name: 'Rohan Unpaid' })
    const due = await M.RentDue.findOne({ tenant: rohan._id, status: { $ne: 'PAID' } }).sort({ billingMonth: 1 })
    const path = `/payments/dues/${due._id}`

    assert.equal((await call('owner', 'POST', `${path}/adjust`, { kind: 'DISCOUNT', change: 500, note: '' })).status, 400)
    { const r = await call('owner', 'POST', `${path}/adjust`, { kind: 'DISCOUNT', change: 9000, note: 'too much' }); assert.equal(r.status, 409, JSON.stringify(r)) }
    await ok('owner', 'POST', `${path}/adjust`, { kind: 'DISCOUNT', change: 500, note: 'Water problem' })
    assert.equal((await M.RentDue.findById(due._id)).amount, 9500)

    assert.equal((await call('owner', 'POST', `${path}/from-security`, { amount: 20000, note: 'too much' })).status, 409)
    const used = await ok('manager', 'POST', `${path}/from-security`, { amount: 2000, note: 'Asked by resident' })
    assert.equal(used.securityLeft, 8000)
    const payment = await M.Payment.findOne({ rentDue: due._id, notes: /^Adjusted from security deposit/ })
    assert.equal(payment.status, 'VERIFIED')
    assert.equal((await call('owner', 'PATCH', `/payments/${payment._id}/correct`, { amount: 1 })).status, 409)
    const preview = await ok('owner', 'GET', `/deposits/tenant/${rohan._id}/preview`)
    assert.equal(preview.depositAmount, 8000)
    assert.equal((await M.Deposit.findOne({ tenant: rohan._id })).adjusted, 2000)

    // The screen reads status, amount and adjusted to decide whether to show the button.
    const held = await ok('owner', 'GET', `/deposits/tenant/${rohan._id}`)
    assert.equal(held.deposit?.status ?? held.status, 'HELD')

    // Once nothing is held, the server says so plainly.
    await M.Deposit.updateOne({ tenant: rohan._id }, { $set: { status: 'SETTLED' } })
    const none = await call('owner', 'POST', `${path}/from-security`, { amount: 100, note: 'none left' })
    assert.equal(none.status, 409)
    assert.match(none.message, /no security held for this resident/)
    await M.Deposit.updateOne({ tenant: rohan._id }, { $set: { status: 'HELD' } })
  })

  it('gives a plain message on a wrong password and never makes the person wait', async () => {
    for (let i = 0; i < 40; i += 1) {
      const r = await call(null, 'POST', '/auth/login', { identifier: OWNER.email, password: 'wrong-password' })
      assert.equal(r.status, 401)
      if (i === 0) assert.equal(r.message, 'Wrong email, ID or password. Please check and try again.')
    }
  })

  it('never sends a message for a demo organisation', async () => {
    const MessageLog = (await import('../src/models/MessageLog.js')).default
    const { deliver } = await import('../src/messaging/deliveryService.js')
    const owner = await M.User.findOne({ role: 'BUSINESS_OWNER' })
    const send = () => deliver({ organization: owner.organization, type: 'TEST', vars: { name: 'A' }, to: { phone: '9000000899', email: 'a@b.test' }, force: ['SMS', 'EMAIL'] })

    await M.User.updateOne({ _id: owner._id }, { isDemo: true })
    const before = await MessageLog.countDocuments()
    assert.deepEqual(await send(), [])
    assert.equal(await MessageLog.countDocuments(), before)
    // A guest can work with the data but not with settings.
    assert.equal((await call('owner', 'PUT', '/notification-settings', {})).status, 403)
    assert.ok((await call('owner', 'POST', '/properties', {})).status !== 403)

    await M.User.updateOne({ _id: owner._id }, { isDemo: false })
    assert.ok((await send()).length > 0)
  })

  it('writes a change log that only the owner reads, with filters, and records prices, payment details and access', async () => {
    const before = await M.ChangeLog.countDocuments()
    const tenantId = String((await M.Tenant.findOne({ organization: ids.org }))._id)
    assert.equal((await call('manager', 'PUT', `/tenants/${tenantId}`, { name: 'Renamed Resident' })).status, 200)
    assert.equal(await M.ChangeLog.countDocuments(), before + 1)
    const list = await ok('owner', 'GET', '/change-log?area=RESIDENTS')
    const row = (list.changes || list)[0]
    assert.equal(row.fields[0].field, 'name')
    assert.equal((await call('manager', 'GET', '/change-log')).status, 403, 'only the owner')
    assert.equal((await call('resident1', 'GET', '/change-log')).status, 403)

    // A price change is recorded under Prices, and the Residents filter leaves it out.
    await ok('owner', 'PUT', `/pricing/property/${ids.property}`, { monthlyPrice: 12500, deposit: 12000, facilities: ['Wi-Fi'] })
    const prices = (await ok('owner', 'GET', '/change-log?area=PRICES')).changes
    assert.match(prices[0].action, /rent ₹12000 to ₹12500/)
    assert.ok(!(await ok('owner', 'GET', '/change-log?area=RESIDENTS')).changes.some((c) => c.area === 'PRICE'))

    // Payment details: only the names of what changed, never the values.
    await call('owner', 'POST', `/payment-settings/property/${ids.property}`, { upiId: 'madeup@okbank', accountName: 'Made Up Name' })
    await call('owner', 'PUT', `/payment-settings/property/${ids.property}`, { upiId: 'other-madeup@okbank' })
    const pay = (await ok('owner', 'GET', '/change-log?area=PAYMENT_DETAILS')).changes
    assert.ok(pay.length >= 1, 'a payment-details change is recorded')
    assert.ok(pay.every((c) => !/okbank/.test(JSON.stringify(c))), 'no UPI ID in the log')

    // Newest first.
    const all = (await ok('owner', 'GET', '/change-log')).changes
    for (let i = 1; i < all.length; i += 1) assert.ok(new Date(all[i - 1].createdAt) >= new Date(all[i].createdAt))
    await ok('owner', 'PUT', `/pricing/property/${ids.property}`, { monthlyPrice: 12000, deposit: 12000, facilities: ['Wi-Fi'] })
  })

  it('refuses a transaction number that another person already used, at booking and at move-in', async () => {
    const body = (name, phone, bedId) => ({ propertyId: ids.property, name, phone, gender: 'MALE', bedId, expectedMoveInDate: ids.today, monthlyRent: 8000, depositAmount: 4000 })
    const first = await ok('owner', 'POST', '/bookings', { ...body('Utr One', '9000000871', ids.beds[3]), receipt: { amount: 1000, method: 'UPI', reference: 'UTR-SHARED-1' } })
    // Somebody else cannot use it for their token.
    assert.equal((await call('owner', 'POST', '/bookings', { ...body('Utr Two', '9000000872', ids.beds[4]), receipt: { amount: 1000, method: 'UPI', reference: 'UTR-SHARED-1' } })).status, 409)
    // The same booking may add to its own token with it.
    assert.equal((await call('owner', 'POST', `/bookings/${first._id}/receipts`, { amount: 500, method: 'UPI', reference: 'UTR-SHARED-1' })).status, 201)
  })

  it('stops a resident changing their own name and mobile number, and keeps the live photo when they add a profile picture', async () => {
    const before = await M.Tenant.findById(ids.tenant1)
    assert.equal((await call('resident1', 'PATCH', '/auth/me', { name: 'Renamed Resident' })).status, 403)
    assert.equal((await call('resident1', 'PATCH', '/auth/me', { phone: '9000000955' })).status, 403)
    const after = await M.Tenant.findById(ids.tenant1)
    assert.deepEqual([after.name, after.phone], [before.name, before.phone])
    // The team can still change them.
    assert.equal((await call('manager', 'PUT', `/tenants/${ids.tenant1}`, { name: 'As On Id' })).status, 200)

    // The live photo taken at booking shows until the resident adds their own.
    const StoredFile = (await import('../src/models/StoredFile.js')).default
    const live = await StoredFile.create({ organization: ids.org, data: PHOTO, mimeType: 'image/png', bytes: PHOTO.length })
    await M.Tenant.updateOne({ _id: ids.tenant1 }, { $push: { 'kyc.documents': { kind: 'PHOTO', storage: 'database', fileId: live._id, mimeType: 'image/png', bytes: PHOTO.length } } })
    const shown = await ok('resident1', 'GET', '/auth/me/photo/info')
    assert.ok(shown.updatedAt)
    assert.equal(shown.isLivePhoto, true)

    const form = new FormData()
    form.append('kind', 'PICTURE')
    form.append('file', new Blob([PHOTO], { type: 'image/png' }), 'me.png')
    const up = await fetch(`${base}/api/auth/me/photo`, { method: 'POST', headers: { cookie: `livana_token=${who.resident1}` }, body: form })
    assert.equal(up.status, 201)
    assert.ok(await StoredFile.exists({ _id: live._id }), 'the live photo is still stored')
    assert.ok((await M.Tenant.findById(ids.tenant1)).kyc.documents.some((d) => String(d.fileId) === String(live._id)), 'the live photo is still on the resident\'s papers')
    const ownShown = await ok('resident1', 'GET', '/auth/me/photo/info')
    assert.equal(ownShown.isLivePhoto, false)
    assert.equal(ownShown.own, true)

    // Removing the profile picture brings the live photo back, and still keeps it.
    await ok('resident1', 'DELETE', '/auth/me/photo')
    const back = await ok('resident1', 'GET', '/auth/me/photo/info')
    assert.ok(back.updatedAt)
    assert.equal(back.isLivePhoto, true)
    assert.ok(await StoredFile.exists({ _id: live._id }))
  })

  it('lists who a complaint can be assigned to, and only for the right property and organization', async () => {
    const Complaint = (await import('../src/models/Complaint.js')).default
    const Property = (await import('../src/models/Property.js')).default
    const StaffAssignment = (await import('../src/models/StaffAssignment.js')).default
    const { generateAccessToken } = await import('../src/utils/token.js')
    const owner = await M.User.findOne({ role: 'BUSINESS_OWNER' })
    const tenant = await M.Tenant.findOne({ organization: ids.org })
    const complaint = await Complaint.create({ organization: ids.org, property: ids.property, tenant: tenant._id, room: ids.room, bed: ids.beds[0], createdBy: owner._id, title: 'Tap leaks', description: 'The tap in the room leaks.', category: 'PLUMBING', priority: 'MEDIUM' })

    // A manager of another property, and a staff member and a stopped manager of this one.
    const other = await Property.create({ organization: ids.org, name: 'Other Place', type: 'PG', address: '1 Road', city: 'Noida', state: 'UP', pincode: '201301', createdBy: owner._id })
    const away = await M.User.create({ name: 'Zed Other', phone: '9000000881', email: 'zed@livana-v2-e2e.test', role: 'PROPERTY_MANAGER', status: 'ACTIVE', organization: ids.org })
    await M.PropertyManagerAssignment.create({ manager: away._id, property: other._id, assignedBy: owner._id, status: 'ACTIVE', permissions: ['VIEW_TENANTS'] })
    const staff = await M.User.create({ name: 'Anil Staff', phone: '9000000882', email: 'anil@livana-v2-e2e.test', role: 'STAFF', status: 'ACTIVE', organization: ids.org })
    await StaffAssignment.create({ designation: 'Caretaker', staff: staff._id, property: ids.property, assignedBy: owner._id, status: 'ACTIVE', permissions: ['VIEW_COMPLAINTS'] })

    const list = (await call('owner', 'GET', `/complaints/${complaint._id}/assignees`)).assignees
    const names = list.map((p) => p.name)
    assert.ok(names.includes('V2 Manager') && names.includes('Anil Staff'))
    assert.ok(list.some((p) => p.role === 'BUSINESS_OWNER'))
    assert.ok(!names.includes('Zed Other'), 'a manager of another property is not listed')
    assert.deepEqual(names, [...names].sort((a, b) => a.localeCompare(b, 'en', { sensitivity: 'base' })))
    assert.equal((await call('manager', 'GET', `/complaints/${complaint._id}/assignees`)).assignees.length, list.length)
    assert.equal((await call('resident1', 'GET', `/complaints/${complaint._id}/assignees`)).status, 403)

    // The owner can be chosen, and assigning moves the complaint to ASSIGNED.
    const ownerRow = list.find((p) => p.role === 'BUSINESS_OWNER')
    assert.equal((await call('owner', 'POST', `/complaints/${complaint._id}/assign`, { assignedTo: String(ownerRow._id) })).status, 200)
    assert.equal((await Complaint.findById(complaint._id)).status, 'ASSIGNED')
    // Someone from another property still cannot be assigned.
    assert.equal((await call('owner', 'POST', `/complaints/${complaint._id}/assign`, { assignedTo: String(away._id) })).status, 403)
    void generateAccessToken
  })
})
