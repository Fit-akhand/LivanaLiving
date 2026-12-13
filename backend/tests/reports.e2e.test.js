// End-to-end HTTP tests for the Reports screen's one answer: GET /api/reports/summary.
// All names, numbers and addresses are made up.
import { after, before, describe, it } from 'node:test'
import assert from 'node:assert/strict'

const given = process.env.E2E_MONGO_URI
const uri = given && (() => { const u = new URL(given); u.pathname = `${u.pathname}_reports`; return u.toString() })()
const OWNER = { name: 'Report Test Owner', phone: '9000000901', email: 'owner@livana-reports-e2e.test', password: 'test-password-only' }

describe('Reports summary', { skip: !uri && 'set E2E_MONGO_URI to run' }, () => {
  let server, base, mongoose, db
  const who = {}
  const ids = {}
  const originals = {}
  let today, addDays, monthBefore

  const call = async (as, path) => {
    const response = await fetch(`${base}/api${path}`, { headers: who[as] ? { cookie: `livana_token=${who[as]}` } : {} })
    return { status: response.status, ...(await response.json().catch(() => ({}))) }
  }
  const ok = async (as, path) => {
    const result = await call(as, path)
    assert.ok(result.status < 300, `${path} -> ${result.status} ${result.message}`)
    return result.data
  }

  before(async () => {
    assert.match(new URL(uri).pathname, /e2e/, 'The test database name must contain "e2e".')
    Object.assign(process.env, {
      JWT_SECRET: 'e2e-reports-secret', MONGODB_URI: uri,
      WHATSAPP_PROVIDER: 'console', SMS_PROVIDER: 'console', EMAIL_PROVIDER: 'console',
      CLOUDINARY_CLOUD_NAME: '', CLOUDINARY_API_KEY: '', CLOUDINARY_API_SECRET: '',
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
    db = mongoose.connection.db
    ;({ todayInIndia: today, addDays } = await import('../src/utils/passRules.js'))
    today = today()
    monthBefore = (m, n = 1) => {
      const [y, mm] = m.split('-').map(Number)
      return new Date(Date.UTC(y, mm - 1 - n, 1)).toISOString().slice(0, 7)
    }

    const setup = await import('../src/setup/livanaSetup.js')
    const data = await import('../src/setup/livanaProperties.js')
    const { generateAccessToken } = await import('../src/utils/token.js')
    const User = (await import('../src/models/User.js')).default
    await setup.setupLivana({ owner: OWNER, properties: data.PROPERTIES, sharing: data.SHARING })
    const owner = await User.findOne({ role: 'BUSINESS_OWNER' })
    who.owner = generateAccessToken(owner)
    const properties = await db.collection('properties').find().sort({ name: 1 }).toArray()
    const [home, other] = properties
    const org = home.organization
    ids.home = String(home._id)
    ids.other = String(other._id)

    // A manager of `home` who may see only complaints and leads.
    const manager = await User.create({ name: 'Limited Manager', phone: '9000000902', email: 'manager@livana-reports-e2e.test', role: 'PROPERTY_MANAGER', status: 'ACTIVE', organization: org })
    await db.collection('propertymanagerassignments').insertOne({ manager: manager._id, property: home._id, assignedBy: owner._id, status: 'ACTIVE', permissions: ['VIEW_COMPLAINTS', 'VIEW_BOOKINGS'], createdAt: new Date(), updatedAt: new Date() })
    who.manager = generateAccessToken(manager)

    // The report month is two months back; the month after it has no rent at all.
    ids.month = monthBefore(today.slice(0, 7), 2)
    ids.empty = monthBefore(today.slice(0, 7), 1)
    const noon = (day) => new Date(`${day}T06:30:00.000Z`)
    const later = addDays(today, 20)
    const tenant = async (name, phone, status, end) => (await db.collection('tenants').insertOne({
      organization: org, property: home._id, name, phone, status, agreementEndDate: end ? noon(end) : null,
      kyc: { status: 'NOT_STARTED', documents: [] }, createdAt: new Date(), updatedAt: new Date(),
    })).insertedId
    const t = {
      paid: await tenant('Asha Paid', '9000000911', 'ACTIVE', addDays(today, -1)),
      partial: await tenant('Bina Partial', '9000000912', 'ACTIVE', addDays(today, 10)),
      overdue: await tenant('Chetan Overdue', '9000000913', 'ACTIVE', addDays(today, 45)),
      unpaid: await tenant('Dev Unpaid', '9000000914', 'NOTICE_PERIOD', addDays(today, 200)),
      none: await tenant('Esha None', '9000000915', 'ACTIVE', null),
      left: await tenant('Farid Left', '9000000916', 'LEFT', null),
    }
    ids.t = Object.fromEntries(Object.entries(t).map(([k, v]) => [k, String(v)]))
    const due = (tenantId, amount, paid, dueDay, status = 'PENDING') => ({
      organization: org, property: home._id, tenant: tenantId, billingMonth: ids.month, amount, paidAmount: paid,
      dueDate: noon(dueDay), status, createdAt: new Date(), updatedAt: new Date(),
    })
    const dues = [
      due(t.paid, 8000, 8000, `${ids.month}-05`, 'PAID'),
      due(t.partial, 8000, 3000, later, 'PARTIAL'),
      due(t.overdue, 9000, 0, `${ids.month}-05`, 'PENDING'),
      due(t.unpaid, 7000, 0, later, 'PENDING'),
      due(t.left, 5000, 0, `${ids.month}-05`, 'CANCELLED'),
    ]
    const dueIds = (await db.collection('rentdues').insertMany(dues)).insertedIds
    // A resident at the second property, so "All properties" has two rows to add up.
    const away = (await db.collection('tenants').insertOne({ organization: org, property: other._id, name: 'Gita Other', phone: '9000000917', status: 'ACTIVE', kyc: { status: 'NOT_STARTED', documents: [] }, createdAt: new Date(), updatedAt: new Date() })).insertedId
    const awayDue = (await db.collection('rentdues').insertOne({ ...due(away, 6000, 6000, `${ids.month}-05`, 'PAID'), property: other._id })).insertedId

    // Rent paid against the month's bills, and security received in the month (held, not income).
    const payment = (tenantId, rentDue, amount, property = home._id) => ({ organization: org, property, tenant: tenantId, rentDue, amount, method: 'UPI', status: 'VERIFIED', paymentDate: noon(`${ids.month}-06`), recordedBy: owner._id, verifiedBy: owner._id, createdAt: new Date(), updatedAt: new Date() })
    await db.collection('payments').insertMany([payment(t.paid, dueIds[0], 8000), payment(t.partial, dueIds[1], 3000), payment(away, awayDue, 6000, other._id)])
    const deposit = (tenantId, amount, agreedAmount, adjusted, property = home._id, status = 'HELD') => ({ organization: org, property, tenant: tenantId, amount, agreedAmount, adjusted, receivedOn: `${ids.month}-03`, method: 'CASH', receipts: [{ amount, method: 'CASH', receivedOn: `${ids.month}-03` }], status, createdAt: new Date(), updatedAt: new Date() })
    await db.collection('deposits').insertMany([deposit(t.paid, 10000, 12000, 2000), deposit(away, 5000, 5000, 0, other._id), deposit(t.left, 4000, 4000, 0, home._id, 'SETTLED')])
    ids.security = { heldNow: 8000 + 5000, used: 2000, toReceive: 2000, residents: 2 }

    // One real expense and one voided; one lead and one removed lead.
    const expense = (amount, status) => ({ organization: org, property: home._id, amount, category: 'ELECTRICITY', expenseDate: noon(`${ids.month}-10`), status, createdAt: new Date(), updatedAt: new Date() })
    await db.collection('expenses').insertMany([expense(500, 'ACTIVE'), expense(9999, 'VOIDED')])
    const lead = (name, extra = {}) => ({ organization: org, property: home._id, name, phone: '9000000990', status: 'NEW', visits: [], createdAt: noon(`${ids.month}-12`), updatedAt: new Date(), ...extra })
    await db.collection('enquiries').insertMany([lead('Kept Lead'), lead('Removed Lead', { deletedAt: new Date() })])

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

  it('gives the owner every section, and a limited manager only the sections they may see', async () => {
    const all = await ok('owner', `/reports/summary?month=${ids.month}`)
    for (const key of ['rent', 'documents', 'agreements', 'money', 'beds', 'security', 'complaints', 'funnel']) assert.ok(all[key], `owner sees ${key}`)
    assert.equal(all.month, ids.month)

    const limited = await ok('manager', `/reports/summary?month=${ids.month}`)
    for (const key of ['rent', 'documents', 'agreements', 'money', 'beds', 'security']) assert.equal(limited[key], null, `${key} is hidden`)
    assert.ok(limited.complaints)
    assert.ok(limited.funnel)
  })

  it('refuses a property the user cannot access, and a bad month', async () => {
    const other = await call('manager', `/reports/summary?propertyId=${ids.other}`)
    assert.equal(other.status, 403)
    assert.match(other.message, /not authorized to access this property/)
    const bad = await call('owner', '/reports/summary?month=2026-13')
    assert.equal(bad.status, 400)
    assert.match(JSON.stringify(bad), /Choose a month/)
    assert.equal((await call(null, '/reports/summary')).status, 401)
  })

  it('works out the rent state of every resident, sorted by biggest balance', async () => {
    const { rent } = await ok('owner', `/reports/summary?propertyId=${ids.home}&month=${ids.month}`)
    const state = Object.fromEntries(rent.rows.map((r) => [r.tenantId, r.state]))
    assert.equal(state[ids.t.paid], 'PAID')
    assert.equal(state[ids.t.partial], 'PARTIAL')
    assert.equal(state[ids.t.overdue], 'OVERDUE')
    assert.equal(state[ids.t.unpaid], 'UNPAID')
    assert.equal(state[ids.t.none], 'NOT_BILLED')
    assert.equal(state[ids.t.left], undefined, 'a cancelled bill and a resident who left are not listed')
    assert.deepEqual([rent.billed, rent.collected, rent.pending], [32000, 11000, 21000])
    assert.equal(rent.hasRent, true)
    const balances = rent.rows.map((r) => r.balance)
    assert.deepEqual(balances, [...balances].sort((a, b) => b - a))
  })

  it('says when a month has no rent and points to the last month that had some', async () => {
    const { rent } = await ok('owner', `/reports/summary?month=${ids.empty}`)
    assert.equal(rent.hasRent, false)
    assert.equal(rent.lastRentMonth, ids.month)
    assert.equal(rent.billed, 0)
  })

  it('groups agreements by when they end', async () => {
    const { agreements } = await ok('owner', `/reports/summary?month=${ids.month}`)
    const ending = Object.fromEntries(agreements.rows.map((r) => [r.tenantId, r.ending]))
    assert.equal(ending[ids.t.paid], 'ENDED')
    assert.equal(ending[ids.t.partial], 'IN_30')
    assert.equal(ending[ids.t.overdue], 'IN_60')
    assert.equal(ending[ids.t.unpaid], 'LATER')
    assert.equal(ending[ids.t.none], 'NO_DATE')
    assert.equal(agreements.rows.at(-1).ending, 'NO_DATE', 'no date last')
  })

  it('returns six months oldest first, without voided expenses or removed leads', async () => {
    const { money, funnel } = await ok('owner', `/reports/summary?month=${ids.month}`)
    assert.equal(money.months.length, 6)
    assert.equal(money.months.at(-1).month, ids.month)
    assert.deepEqual(money.months.map((m) => m.month), [...money.months.map((m) => m.month)].sort())
    assert.equal(money.months.at(-1).expenses, 500)
    assert.ok('rent' in money.months.at(-1) && 'security' in money.months.at(-1))
    assert.deepEqual(money.byCategory, [{ name: 'ELECTRICITY', amount: 500 }])
    assert.equal(funnel.leads, 1)
    assert.equal(funnel.rows.length, funnel.leads, 'the leads list matches the count')
    assert.deepEqual(funnel.rows.map((r) => r.name), ['Kept Lead'], 'a removed lead never appears')
    assert.match(funnel.rows[0].cameOn, /^\d{4}-\d{2}-\d{2}$/)
  })

  it('keeps security apart from rent collected', async () => {
    const { money } = await ok('owner', `/reports/summary?month=${ids.month}`)
    const last = money.months.at(-1)
    assert.deepEqual([last.rent, last.security], [8000 + 3000 + 6000, 10000 + 5000 + 4000])
    assert.equal('collection' in last, false, 'no figure mixes rent and security')
  })

  it('splits rent and money by property, adding up to the totals', async () => {
    const { rent, money } = await ok('owner', `/reports/summary?month=${ids.month}`)
    assert.equal(rent.byProperty.length, await db.collection('properties').countDocuments(), 'a row for every property')
    for (const key of ['rent', 'collected', 'pending']) assert.equal(rent.byProperty.reduce((s, r) => s + r[key], 0), { rent: rent.billed, collected: rent.collected, pending: rent.pending }[key], key)
    const last = money.months.at(-1)
    for (const [key, total] of [['rent', last.rent], ['security', last.security], ['spent', last.expenses]]) assert.equal(money.byProperty.reduce((s, r) => s + (r[key] || 0), 0), total, key)
    const one = await ok('owner', `/reports/summary?propertyId=${ids.home}&month=${ids.month}`)
    assert.equal(one.rent.byProperty, null, 'no table for a single property')
  })

  it('shows how late overdue rent is and compares with last month', async () => {
    const { rent } = await ok('owner', `/reports/summary?propertyId=${ids.home}&month=${ids.month}`)
    const overdue = rent.rows.find((r) => r.tenantId === ids.t.overdue)
    assert.ok(overdue.daysLate > 30)
    assert.equal(overdue.late, 'LATE_MORE')
    assert.deepEqual(rent.late.LATE_MORE, { count: 1, amount: 9000 })
    assert.equal(rent.rows.find((r) => r.tenantId === ids.t.paid).late, null, 'paid rent is not late')
    assert.deepEqual(rent.previous, { month: monthBefore(ids.month), billed: 0, collected: 0 })
  })

  it('counts beds and security, adding up per property', async () => {
    const { beds, security } = await ok('owner', `/reports/summary?month=${ids.month}`)
    assert.ok(beds.total > 0)
    assert.equal(beds.occupied + beds.vacant + beds.booked + beds.maintenance, beds.total, 'beds add up')
    for (const key of ['total', 'occupied', 'vacant']) assert.equal(beds.byProperty.reduce((s, r) => s + r[key], 0), beds[key], key)
    assert.deepEqual([security.heldNow, security.used, security.toReceive, security.residents], [ids.security.heldNow, ids.security.used, ids.security.toReceive, ids.security.residents])
    assert.equal(security.byProperty.reduce((s, r) => s + r.heldNow, 0), security.heldNow)
  })

  it('makes dashboard net income rent collected minus expenses, without security', async () => {
    const home = await ok('owner', `/dashboard/home?month=${ids.month}`)
    assert.equal(home.collection.total, 8000 + 3000 + 6000)
    assert.equal(home.collection.security, 19000)
    assert.equal(home.expenses.total, 500)
    assert.equal(home.net.total, home.collection.total - home.expenses.total)
  })
})
