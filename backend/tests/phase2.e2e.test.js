// End-to-end HTTP tests: security still to come, and money saved only once. All people are made up.
import { after, before, describe, it } from 'node:test'
import assert from 'node:assert/strict'

const given = process.env.E2E_MONGO_URI
const uri = given && (() => { const u = new URL(given); u.pathname = `${u.pathname}_phase2`; return u.toString() })()
const OWNER = { name: 'List Test Owner', phone: '9000000901', email: 'owner@livana-phase2-e2e.test', password: 'test-password-only' }

describe('Security to come, and save once', { skip: !uri && 'set E2E_MONGO_URI to run' }, () => {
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
    return result.data
  }
  let token, beds = [], n = 0
  const post = async (as, path, body, key) => {
    const response = await fetch(`${base}/api${path}`, {
      method: 'POST', headers: { cookie: `livana_token=${who[as]}`, 'content-type': 'application/json', ...(key ? { 'idempotency-key': key } : {}) }, body: JSON.stringify(body),
    })
    return { status: response.status, ...(await response.json().catch(() => ({}))) }
  }
  const today = () => new Date(Date.now() + 5.5 * 3600000).toISOString().slice(0, 10)
  const back = (months) => { const [y, m] = today().split('-').map(Number); return new Date(Date.UTC(y, m - 1 - months, 1)).toISOString().slice(0, 7) }
  // Someone who already lives here: a bed, the bills from `months` ago up to now, and the security.
  const move = async (name, { bed = beds.shift(), months = 0, agreed = 0, received = 0 } = {}) => {
    n += 1
    return post('owner', '/allocations/existing', {
      bedId: bed._id, name, phone: String(9200000000 + n), gender: 'MALE', moveInDate: `${back(months)}-01`, monthlyRent: 5000, dueDay: 1, makeAgreement: false,
      security: { amount: received, agreed, receivedOn: today(), method: 'CASH' }, rent: { mode: 'UNPAID', fromMonth: back(months) },
    })
  }
  const add = async (...args) => { const r = await move(...args); assert.equal(r.status, 201, r.message); return String(r.data.tenantId) }
  const dueOf = (tenant) => M.RentDue.findOne({ tenant }).sort({ billingMonth: 1 }).lean()

  before(async () => {
    assert.match(new URL(uri).pathname, /e2e/, 'The test database name must contain "e2e".')
    Object.assign(process.env, {
      JWT_SECRET: 'e2e-phase2-secret', MONGODB_URI: uri, FRONTEND_URL: 'http://localhost:5173',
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
    beds = await M.Bed.find({ property: home, status: 'AVAILABLE' }).limit(12).lean()

    for (const [key, phone, permissions] of [['manager', '9000000902', ['VIEW_PAYMENTS', 'COLLECT_RENT', 'VIEW_TENANTS']], ['plain', '9000000903', ['VIEW_TENANTS']]]) {
      const user = await M.User.create({ name: key, phone, role: 'PROPERTY_MANAGER', status: 'ACTIVE', organization: org })
      await M.PropertyManagerAssignment.create({ manager: user._id, property: home, assignedBy: owner._id, status: 'ACTIVE', permissions })
      who[key] = token(user)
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

  it('counts rent and security still to come the same on every screen', async () => {
    const two = await add('Two Bills', { months: 1, agreed: 8000, received: 3000 })
    const none = await add('Nothing Given', { agreed: 6000 })
    const left = await add('Has Left', { agreed: 9000 })
    await M.Tenant.updateOne({ _id: left }, { status: 'LEFT' })
    const only = await add('Only Security', { agreed: 4000, received: 1000 })
    const booked = await add('From Booking')
    await M.Booking.collection.insertOne({ organization: org, property: home, tenant: new mongoose.Types.ObjectId(booked), status: 'COMPLETED', depositAmount: 2500, checkedInAt: new Date(), bookingNumber: 'T1' })
    await M.RentDue.updateMany({ tenant: only }, { status: 'PAID', paidAmount: 5000 })
    const deposit = await M.Deposit.findOne({ tenant: none }).lean()
    assert.deepEqual([deposit.amount, deposit.agreedAmount, deposit.receipts.length], [0, 6000, 0])

    // Rent: 2 bills + 1 + 1. Security: 5000 + 6000 + 3000 + 2500. The one who left is not in it.
    const want = { rent: 20000, security: 16500, total: 36500 }
    const dash = await ok('owner', 'GET', '/dashboard/home')
    assert.deepEqual({ rent: dash.dues.rent, security: dash.dues.security, total: dash.dues.total }, want)
    assert.equal(dash.properties.find((p) => String(p._id) === String(home)).dues, want.total)
    const rent = await ok('owner', 'GET', '/rent/dues/page')
    assert.deepEqual(rent.pending, want)
    assert.equal(rent.security.reduce((sum, r) => sum + r.left, 0), want.security)
    const collect = await ok('manager', 'GET', '/payments/collectable')
    assert.deepEqual(collect.pending, want)
    assert.equal(collect.dues.reduce((sum, d) => sum + d.security, 0), want.security, 'the security is on one bill only')
    assert.deepEqual(collect.dues.filter((d) => String(d.tenantId) === two).map((d) => d.security), [5000, 0])
    assert.deepEqual(collect.dues.filter((d) => String(d.tenantId) === only).map((d) => [d.rentDueId, d.security]), [[null, 3000]])
    const cards = await ok('owner', 'GET', '/tenants/cards')
    const list = cards.tenants || cards.cards || cards
    assert.equal(list.reduce((sum, t) => sum + t.pending.amount, 0), want.total)
    const map = await ok('owner', 'GET', `/rooms/map?propertyId=${home}`)
    const pending = []
    JSON.stringify(map, (key, value) => { if (key === 'pending' && typeof value === 'number') pending.push(value); return value })
    assert.equal(pending.reduce((a, b) => a + b, 0), want.total)
    assert.deepEqual(await ok('owner', 'GET', `/rent/pending/${two}`), { rent: 10000, security: 5000, total: 15000, overdue: true, agreed: 8000, received: 3000 })
    assert.equal((await ok('owner', 'GET', '/reports/summary')).security.toReceive, want.security)
    assert.equal((await call('plain', 'GET', `/rent/pending/${two}`)).status, 403)
  })

  it('takes the rest of the security, once', async () => {
    const id = await add('Pays Later', { agreed: 6000 })
    const path = `/onboarding/${id}/deposit-payments`
    const body = { amount: 2000, method: 'CASH', receivedOn: today() }
    assert.equal((await post('plain', path, body)).status, 403)
    const tries = await Promise.all(Array.from({ length: 4 }, () => post('manager', path, body, 'security-key-1')))
    assert.deepEqual(tries.map((r) => r.status), [201, 201, 201, 201])
    let deposit = await M.Deposit.findOne({ tenant: id }).lean()
    assert.deepEqual([deposit.amount, deposit.receipts.length], [2000, 1])
    assert.equal((await post('manager', path, { ...body, amount: 4001 })).status, 400)
    assert.equal((await post('manager', path, { ...body, receivedOn: '2999-01-01' })).status, 400)
    assert.equal((await post('manager', path, { ...body, amount: 4000 })).status, 201)
    assert.equal((await ok('owner', 'GET', `/rent/pending/${id}`)).security, 0)
    // A correction keeps the parts adding up to the total.
    await ok('owner', 'PUT', `/deposits/tenant/${id}`, { amount: 5500, agreedAmount: 6000, receivedOn: today(), method: 'CASH' })
    deposit = await M.Deposit.findOne({ tenant: id }).lean()
    assert.equal(deposit.receipts.reduce((sum, r) => sum + r.amount, 0), 5500)
    assert.equal((await call('owner', 'PUT', `/deposits/tenant/${id}`, { amount: 7000, receivedOn: today(), method: 'CASH' })).status, 400)
  })

  it('saves the same payment sent 5 times as one', async () => {
    const id = await add('Taps Five Times')
    const body = { rentDueId: String((await dueOf(id))._id), amount: 2000, method: 'CASH', paymentDate: today(), verify: true }
    const tries = await Promise.all(Array.from({ length: 5 }, () => post('owner', '/payments', body, 'payment-key-1')))
    assert.ok(tries.every((r) => r.status < 300), JSON.stringify(tries.map((r) => [r.status, r.message])))
    assert.equal(await M.Payment.countDocuments({ tenant: id }), 1)
    assert.equal((await dueOf(id)).paidAmount, 2000)
    const different = await post('owner', '/payments', { ...body, amount: 2100 }, 'payment-key-1')
    assert.deepEqual([different.status, different.message], [409, 'A different payment was already saved from this form. Reload the page and check it.'])
    assert.equal((await post('owner', '/payments', body, 'short')).status, 400)
  })

  it('gives a bed to one person, and a person one bed', async () => {
    const bed = beds.shift()
    const [a, b] = await Promise.all([move('First Person', { bed }), move('Second Person', { bed })])
    assert.deepEqual([a.status, b.status].sort(), [201, 409])
    assert.equal(await M.Allocation.countDocuments({ bed: bed._id, status: 'ACTIVE' }), 1)
    const stay = await M.Allocation.findOne({ bed: bed._id }).lean()
    const { _id, ...copy } = stay
    await assert.rejects(M.Allocation.create({ ...copy, tenant: new mongoose.Types.ObjectId() }), { code: 11000 })
    await assert.rejects(M.Allocation.create({ ...copy, bed: beds[0]._id }), { code: 11000 })
    await M.Allocation.create({ ...copy, status: 'ENDED', endDate: new Date() }) // old stays do not count
    assert.ok(_id)
  })

  it('settles once when pressed twice', async () => {
    const id = await add('Leaves Today', { agreed: 9000, received: 9000 })
    await M.Tenant.updateOne({ _id: id }, { status: 'NOTICE' })
    const press = (key) => post('owner', `/deposits/tenant/${id}/settle`, { deductions: [], refundMethod: 'CASH', settledOn: today() }, key)
    const [a, b] = await Promise.all([press('settle-key-1'), press('settle-key-1')])
    assert.ok(a.status < 300 && b.status < 300, `${a.message} ${b.message}`)
    assert.equal((await press('settle-key-2')).status, 409)
    assert.equal(await M.Payment.countDocuments({ tenant: id }), 1)
    assert.deepEqual([(await dueOf(id)).paidAmount, (await M.Deposit.findOne({ tenant: id })).settlement.refundAmount], [5000, 4000])
  })

  it('saves nothing when a step fails halfway', async () => {
    const id = await add('Half Way', { agreed: 9000, received: 9000 })
    await M.Tenant.updateOne({ _id: id }, { status: 'NOTICE' })
    const due = await dueOf(id)
    const { save } = M.RentDue.prototype
    M.RentDue.prototype.save = async () => { throw new Error('The database stopped') }
    try {
      const pay = { rentDueId: String(due._id), amount: 1000, method: 'CASH', paymentDate: today(), verify: true }
      assert.equal((await post('owner', '/payments', pay, 'half-key-001')).status, 500)
      assert.equal((await post('owner', `/deposits/tenant/${id}/settle`, { deductions: [], refundMethod: 'CASH' }, 'half-key-002')).status, 500)
      assert.equal((await post('owner', `/payments/dues/${due._id}/from-security`, { amount: 500, note: 'Asked for it' }, 'half-key-003')).status, 500)
    } finally { M.RentDue.prototype.save = save }
    assert.equal(await M.Payment.countDocuments({ tenant: id }), 0)
    const deposit = await M.Deposit.findOne({ tenant: id }).lean()
    assert.deepEqual([deposit.status, deposit.adjusted || 0, (await dueOf(id)).paidAmount], ['HELD', 0, 0])
    assert.equal(await M.SavedRequest.countDocuments({ key: /^half-key/ }), 0, 'the same form can be saved again')
    assert.equal((await post('owner', `/deposits/tenant/${id}/settle`, { deductions: [], refundMethod: 'CASH' }, 'half-key-002')).status < 300, true)
  })
})
