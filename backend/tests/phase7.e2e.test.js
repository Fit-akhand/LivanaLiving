// End-to-end HTTP tests: cash with managers and end of day. All people are made up.
import { after, before, describe, it } from 'node:test'
import assert from 'node:assert/strict'

const given = process.env.E2E_MONGO_URI
const uri = given && (() => { const u = new URL(given); u.pathname = `${u.pathname}_phase7`; return u.toString() })()
const OWNER = { name: 'List Test Owner', phone: '9000000601', email: 'owner@livana-phase7-e2e.test', password: 'test-password-only' }

describe('Cash and end of day', { skip: !uri && 'set E2E_MONGO_URI to run' }, () => {
  let server, base, mongoose, M, org, home
  const who = {}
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
    assert.ok(result.status < 300, `${args[1]} ${args[2]} -> ${result.status} ${result.message}`)
    return result.data ?? result // the older complaint answers have no "data"
  }
  let token, manager, buyer, n = 0
  const today = () => new Date(Date.now() + 5.5 * 3600000).toISOString().slice(0, 10)
  const upload = async (as, path, name, buffer, type, fields = {}) => {
    const form = new FormData()
    for (const [k, v] of Object.entries(fields)) form.append(k, v)
    form.append('file', new Blob([buffer], { type }), name)
    const response = await fetch(`${base}/api${path}`, { method: 'POST', headers: { cookie: `livana_token=${who[as]}` }, body: form })
    return { status: response.status, ...(await response.json().catch(() => ({}))) }
  }
  const status = async (as, path) => (await fetch(`${base}/api${path}`, { headers: { cookie: `livana_token=${who[as]}` } })).status
  const day = (n) => new Date(Date.parse(today()) + n * 86400000).toISOString().slice(0, 10)
  const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64')

  before(async () => {
    assert.match(new URL(uri).pathname, /e2e/, 'The test database name must contain "e2e".')
    Object.assign(process.env, {
      JWT_SECRET: 'e2e-phase7-secret', MONGODB_URI: uri, FRONTEND_URL: 'http://localhost:5173',
      WHATSAPP_PROVIDER: 'console', SMS_PROVIDER: 'console', EMAIL_PROVIDER: 'console',
      CLOUDINARY_CLOUD_NAME: '', CLOUDINARY_API_KEY: '', CLOUDINARY_API_SECRET: '',
    })
    for (const method of ['log', 'info', 'warn', 'error', 'debug']) { originals[method] = console[method]; console[method] = () => {} }
    const { default: app } = await import('../src/app.js')
    mongoose = (await import('mongoose')).default
    await mongoose.connect(uri)
    await mongoose.connection.dropDatabase()
    M = mongoose.models
    await Promise.all(Object.values(M).map((model) => model.init()))
    const setup = await import('../src/setup/livanaSetup.js')
    const data = await import('../src/setup/livanaProperties.js')
    ;({ generateAccessToken: token } = await import('../src/utils/token.js'))
    await setup.setupLivana({ owner: OWNER, properties: data.PROPERTIES, sharing: data.SHARING })
    const owner = await M.User.findOne({ role: 'BUSINESS_OWNER' })
    who.owner = token(owner)
    org = owner.organization
    ;[home] = (await M.Property.find().sort({ name: 1 })).map((p) => p._id)

    const all = ['VIEW_EXPENSES', 'ADD_EXPENSES', 'EDIT_EXPENSES', 'REMOVE_EXPENSES', 'VIEW_PAYMENTS', 'COLLECT_RENT', 'VERIFY_PAYMENTS', 'VIEW_TENANTS', 'EDIT_TENANTS', 'VIEW_BOOKINGS', 'MANAGE_BOOKINGS']
    for (const [key, phone, permissions] of [['manager', '9000000602', all], ['buyer', '9000000603', ['ADD_EXPENSES', 'VIEW_EXPENSES']]]) {
      const user = await M.User.create({ name: key, phone, role: 'PROPERTY_MANAGER', status: 'ACTIVE', organization: org })
      await M.PropertyManagerAssignment.create({ manager: user._id, property: home, assignedBy: owner._id, status: 'ACTIVE', permissions })
      who[key] = token(user)
      if (key === 'manager') manager = String(user._id)
      else buyer = String(user._id)
    }
    server = app.listen(0)
    await new Promise((resolve) => server.once('listening', resolve))
    base = `http://127.0.0.1:${server.address().port}`
  })

  after(async () => {
    Object.assign(console, originals)
    await new Promise((resolve) => server?.close(resolve))
    await mongoose?.connection.dropDatabase()
    await mongoose?.disconnect()
  })

  const resident = async (name, months = 1) => {
    n += 1
    const phone = String(9100000600 + n)
    const user = await M.User.create({ name, phone, email: `r${n}@livana-phase7-e2e.test`, passwordHash: 'x', role: 'TENANT', status: 'ACTIVE', organization: org })
    const tenant = await M.Tenant.create({ organization: org, property: home, user: user._id, name, phone, email: user.email, gender: 'MALE', moveInDate: new Date('2026-01-01'), status: 'ACTIVE' })
    who[name] = token(user)
    const oid = () => new mongoose.Types.ObjectId()
    const dues = []
    for (let i = 0; i < months; i++) {
      const { insertedId } = await M.RentDue.collection.insertOne({ organization: org, property: home, tenant: tenant._id, allocation: oid(), rentPlan: oid(), billingMonth: day(-31 * i).slice(0, 7), dueDate: new Date(), amount: 5000, paidAmount: 0, status: 'PENDING', createdAt: new Date() })
      dues.push(String(insertedId))
    }
    return { id: String(tenant._id), dues }
  }
  const pay = (as, rentDueId, extra = {}) => ok(as, 'POST', '/payments', { rentDueId, amount: 1000, method: 'CASH', paymentDate: today(), verify: true, ...extra })
  const spend = async (as, amount, extra = {}) => (await ok(as, 'POST', '/expenses', { propertyId: home, category: 'GROCERY', amount, paymentMethod: 'CASH', spentBy: `user:${manager}`, expenseDate: today(), ...extra })).expense
  const book = (as = 'manager', query = '') => ok(as, 'GET', `/cash/book${query}`)
  const dayPage = (as = 'manager', d = today()) => ok(as, 'GET', `/end-of-day/${home}?day=${d}`)
  const close = (as, body) => call(as, 'POST', `/end-of-day/${home}/close`, { day: today(), ...body })
  let ravi, start

  it('counts nothing until the owner starts it, and only the owner can', async () => {
    ravi = await resident('Ravi Cash', 4)
    assert.equal((await book()).started, false)
    assert.equal((await call('manager', 'PUT', `/cash/start/${manager}`, { day: today(), amount: 1 })).status, 403)
    assert.equal((await call('manager', 'GET', '/cash')).status, 403)
    assert.equal((await call('buyer', 'GET', `/cash/book?managerId=${manager}`)).status, 403)
    assert.equal((await call('manager', 'POST', '/cash/handovers', { amount: 10, day: today() })).status, 409)
    assert.equal((await call('owner', 'PUT', `/cash/start/${manager}`, { day: day(1), amount: 0 })).status, 400)
    start = day(-5)
    await pay('manager', ravi.dues[0], { amount: 700, paymentDate: day(-6) }) // before the first day: part of what they held
    await ok('owner', 'PUT', `/cash/start/${manager}`, { day: start, amount: 2000 })
    assert.equal((await book()).inHand, 2000)
  })

  it('works out the cash in hand from what is already entered', async () => {
    await pay('manager', ravi.dues[0], { amount: 1500 })
    await pay('manager', ravi.dues[0], { amount: 300, method: 'UPI', transactionReference: 'T7UPI1' })
    await pay('owner', ravi.dues[1], { amount: 400 }) // the owner took this
    // A resident says they paid cash: it is with whoever confirms it.
    const said = await M.Payment.create({ organization: org, property: home, tenant: ravi.id, rentDue: ravi.dues[1], amount: 600, method: 'CASH', paymentDate: new Date(), status: 'PENDING', recordedBy: (await M.User.findOne({ name: 'Ravi Cash' }))._id })
    assert.equal((await book()).taken, 1500, 'not before it is confirmed')
    assert.deepEqual((await dayPage()).collection.waiting.map((w) => w.amount), [600])
    await ok('manager', 'POST', `/payments/${said._id}/verify`, {})

    // Security of 3000 in cash, then 1000 of it pays rent: no new cash.
    await ok('manager', 'PUT', `/deposits/tenant/${ravi.id}`, { amount: 3000, agreedAmount: 3000, receivedOn: today(), method: 'CASH' })
    await M.Payment.create({ organization: org, property: home, tenant: ravi.id, rentDue: ravi.dues[2], amount: 1000, method: 'CASH', paymentDate: new Date(), status: 'VERIFIED', recordedBy: manager, verifiedBy: manager, notes: 'Adjusted from security deposit: agreed' })
    // Advance of 6000 pays rent by itself; 500 of it goes back.
    const { advance } = await ok('manager', 'POST', '/advances', { tenantId: ravi.id, amount: 20000, method: 'CASH', receivedOn: today() })
    await ok('manager', 'POST', `/advances/${advance._id}/return`, { amount: 500, method: 'CASH', returnedOn: today() })
    await spend('manager', 800)
    await spend('buyer', 200) // someone else typed it, the manager's cash paid it
    await spend('manager', 900, { spentBy: `user:${buyer}` })
    await spend('manager', 950, { paymentMethod: 'UPI', spentBy: null })

    const b = await book()
    assert.deepEqual([b.start, b.taken, b.spent, b.givenBack, b.handedOver], [2000, 1500 + 600 + 3000 + 20000, 1000, 500, 0])
    assert.equal(b.inHand, 2000 + 25100 - 1000 - 500)
    const { people } = await ok('owner', 'GET', '/cash')
    assert.deepEqual(people.map((p) => [p.name, p.started, p.inHand]), [['buyer', false, undefined], ['manager', true, b.inHand]])
  })

  it('counts a booking token once, on the day it was taken', async () => {
    const before = (await book()).inHand
    const bed = await M.Bed.findOne({ property: home, status: 'AVAILABLE' })
    const booking = await ok('manager', 'POST', '/bookings', { propertyId: home, name: 'Token Guest', phone: '9100000699', gender: 'MALE', bedId: String(bed._id), roomId: String(bed.room), expectedMoveInDate: today(), monthlyRent: 5000, depositAmount: 4000, amount: 1000, receipt: { amount: 1000, method: 'CASH' } })
    await M.Booking.updateOne({ _id: booking._id }, { $set: { 'receipts.0.receivedOn': day(-1) } })
    assert.equal((await book()).inHand, before + 1000)
    await ok('owner', 'POST', `/bookings/${booking._id}/move-in`, { bedId: String(bed._id), moveInDate: today(), monthlyRent: 5000, firstMonthRent: 5000, dueDay: 5, depositAmount: 4000, skipDetails: true })
    assert.equal((await book()).inHand, before + 1000, 'moving in moves no new money')
    assert.equal((await dayPage('manager', day(-1))).collection.total, 1000)
    assert.ok(!(await dayPage()).collection.entries.some((e) => e.name === 'Token Guest'))
    assert.equal((await dayPage()).bookings.created.length, 1)
  })

  it('keeps a handover with the manager until the owner says it was received', async () => {
    const full = (await book()).inHand
    assert.equal((await call('manager', 'POST', '/cash/handovers', { amount: full + 1, day: today() })).status, 409, 'not more than is in hand')
    // Two at once, together more than is in hand: only one goes through.
    const half = Math.ceil(full * 0.6)
    const both = await Promise.all([call('manager', 'POST', '/cash/handovers', { amount: half, day: today() }), call('manager', 'POST', '/cash/handovers', { amount: half + 1, day: today() })])
    assert.deepEqual(both.map((r) => r.status).sort(), [201, 409])
    const amount = both.find((r) => r.status === 201).data.handover.amount
    assert.equal((await call('manager', 'POST', '/cash/handovers', { amount, day: today() })).status, 409, 'the same entry within a minute')
    let b = await book()
    assert.deepEqual([b.inHand, b.waiting, b.handedOver], [full, amount, 0])

    const { waiting } = await ok('owner', 'GET', '/cash')
    assert.equal(waiting.length, 1)
    const answer = (as, body) => call(as, 'POST', `/cash/handovers/${waiting[0]._id}/answer`, body)
    assert.equal((await answer('manager', { received: true })).status, 403)
    assert.equal((await answer('owner', { received: false })).status, 400, 'a reason is needed')
    assert.equal((await answer('owner', { received: true })).status, 200)
    assert.equal((await answer('owner', { received: true })).status, 409)
    b = await book()
    assert.deepEqual([b.inHand, b.waiting, b.handedOver], [full - amount, 0, amount])

    // The owner's own entry is confirmed at once; one that was not received stays with the manager.
    await ok('owner', 'POST', '/cash/handovers', { managerId: manager, amount: 100, day: today() })
    assert.equal((await book()).inHand, full - amount - 100)
    const refused = (await ok('manager', 'POST', '/cash/handovers', { amount: 50, day: today() })).handover
    await ok('owner', 'POST', `/cash/handovers/${refused._id}/answer`, { received: false, reason: 'Did not get it' })
    b = await book()
    assert.deepEqual([b.inHand, b.handovers[0].status, b.handovers[0].reason], [full - amount - 100, 'REFUSED', 'Did not get it'])
  })

  it('closes the day with the counted cash, and shows what changed afterwards', async () => {
    let page = await dayPage()
    const [cash] = page.cash
    assert.equal(cash.began + cash.taken - cash.spent - cash.givenBack - cash.handedOver, cash.expected)
    assert.equal(cash.expected, (await book()).inHand)
    assert.equal((await close('owner', { counted: 1 })).status, 403, 'managers close the day')
    assert.equal((await close('manager', {})).status, 400, 'the cash must be counted')
    const short = await close('manager', { counted: cash.expected - 70 })
    assert.equal(short.status, 400)
    assert.match(short.message, /Say why/)
    assert.equal((await close('manager', { counted: cash.expected, seen: cash.expected - 5 })).status, 409, 'something changed while counting')
    assert.equal((await close('manager', { counted: cash.expected - 70, reason: 'Gave change', note: 'All fine', seen: cash.expected })).status, 201)
    const owner = (await M.User.findOne({ role: 'BUSINESS_OWNER' }))._id
    assert.ok(await M.Notification.exists({ recipient: owner, title: 'Day closed: cash short', message: /short by ₹70: Gave change/ }))

    page = await dayPage()
    assert.deepEqual([page.closings.length, page.closings[0].cash.difference, page.changed.length], [1, -70, 0])
    await spend('manager', 250) // added later
    page = await dayPage('owner')
    assert.deepEqual(page.changed.map((c) => [c.key, c.change]), [['expenses', 250], ['cash', -250]])
    await ok('manager', 'POST', `/end-of-day/${home}/close`, { day: today(), counted: cash.expected - 250 })
    page = await dayPage()
    assert.deepEqual([page.closings.length, page.changed.length], [2, 0], 'closed again, the old closing kept')
    const list = await ok('owner', 'GET', `/end-of-day?day=${today()}`)
    assert.equal(list.closed, 1)
    assert.ok(list.properties.length > 1)
    assert.equal((await call('manager', 'GET', `/end-of-day/${home}?day=${day(1)}`)).status, 400)
  })

  it('a handover still waiting is not in the cash to count, and confirming it changes no closed day', async () => {
    const { handover } = await ok('manager', 'POST', '/cash/handovers', { amount: 30, day: today() })
    const [cash] = (await dayPage()).cash
    assert.deepEqual([cash.waiting, cash.expected], [30, (await book()).inHand - 30])
    await ok('manager', 'POST', `/end-of-day/${home}/close`, { day: today(), counted: cash.expected })
    await ok('owner', 'POST', `/cash/handovers/${handover._id}/answer`, { received: true })
    assert.deepEqual((await dayPage()).changed, [])
  })

  it('shows each person only their parts, and gives the day as a sheet', async () => {
    const mine = await dayPage('buyer')
    assert.deepEqual([mine.collection, mine.givenBack, mine.bookings], [null, null, null])
    assert.ok(mine.expenses.total > 0)
    assert.ok(!JSON.stringify(mine).includes('Gave change') && mine.closings.every((c) => !c.cash && !('collection' in c.totals)), 'the counted cash of another manager is not sent')
    assert.equal((await dayPage('owner')).closings[0].cash.difference, 0)
    const { readSheet } = await import('../src/utils/sheetFile.js')
    const response = await fetch(`${base}/api/end-of-day/${home}/excel?day=${today()}`, { headers: { cookie: `livana_token=${who.manager}` } })
    assert.equal(response.status, 200)
    const file = Buffer.from(await response.arrayBuffer())
    const summary = JSON.stringify(readSheet(file))
    for (const text of ['End of day', 'Should be in hand', 'Reason']) assert.ok(summary.includes(text), text)
    const { inflateRawSync } = await import('node:zlib')
    const at = file.indexOf('xl/workbook.xml')
    const names = inflateRawSync(file.subarray(at + 'xl/workbook.xml'.length)).toString()
    for (const name of ['Summary', 'Collection', 'Expenses', 'Bookings']) assert.ok(names.includes(`name="${name}"`), name)
    assert.equal((await call('Ravi Cash', 'GET', `/end-of-day/${home}`)).status, 403)
  })

  it('keeps someone who left in the list while they hold cash', async () => {
    await M.User.updateOne({ _id: manager }, { status: 'SUSPENDED' })
    const { people } = await ok('owner', 'GET', '/cash')
    const left = people.find((p) => p.name === 'manager')
    assert.deepEqual([left.left, left.inHand > 0], [true, true])
    await ok('owner', 'POST', '/cash/handovers', { managerId: manager, amount: left.inHand, day: today() })
    assert.ok(!(await ok('owner', 'GET', '/cash')).people.some((p) => p.name === 'manager'))
  })
})
