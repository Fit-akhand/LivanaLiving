// One full story with made-up people, from moving in to the settlement. After each step the dashboard, the
// cash book and the month end must say the same. The clock is set to last month, so that the month can be closed.
import { after, before, describe, it, mock } from 'node:test'
import assert from 'node:assert/strict'

const given = process.env.E2E_MONGO_URI
const uri = given && (() => { const u = new URL(given); u.pathname = `${u.pathname}_story`; return u.toString() })()
const OWNER = { name: 'Month Test Owner', phone: '9000000201', email: 'owner@livana-story-e2e.test', password: 'test-password-only' }

const today = () => new Date(Date.now() + 5.5 * 3600000).toISOString().slice(0, 10)
const monthBack = (n) => { const [y, m] = today().split('-').map(Number); return new Date(Date.UTC(y, m - 1 - n, 1)).toISOString().slice(0, 7) }
const lastOf = (month) => new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5)), 0)).toISOString().slice(0, 10)

describe('The full story', { skip: !uri && 'set E2E_MONGO_URI to run' }, () => {
  let server, base, mongoose, M, org, home, token, manager, people
  const who = {}
  const originals = {}
  const [LAST, NOW] = [monthBack(1), monthBack(0)]
  const realNow = Date.now()
  // Sign-ins are made again, because they last only a few minutes.
  const goTo = (day) => { mock.timers.setTime(Date.parse(`${day}T06:00:00Z`)); for (const [key, user] of Object.entries(people)) who[key] = token(user) }

  const raw = (as, method, path, body) => fetch(`${base}/api${path}`, {
    method, headers: { ...(who[as] ? { cookie: `livana_token=${who[as]}` } : {}), ...(body ? { 'content-type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined,
  })
  const call = async (...args) => { const response = await raw(...args); return { status: response.status, ...(await response.json().catch(() => ({}))) } }
  const ok = async (...args) => {
    const result = await call(...args)
    assert.ok(result.status < 300, `${args[1]} ${args[2]} -> ${result.status} ${result.message} ${JSON.stringify(result.errors || '')}`)
    return result.data ?? result
  }

  before(async () => {
    assert.match(new URL(uri).pathname, /e2e/, 'The test database name must contain "e2e".')
    Object.assign(process.env, {
      JWT_SECRET: 'e2e-story-secret', ACCOUNTS_FROM: `${LAST}-01`, MONGODB_URI: uri, FRONTEND_URL: 'http://localhost:5173',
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
    await M.Property.collection.updateMany({}, { $set: { createdAt: new Date('2025-01-01') } })
    home = (await M.Property.find().sort({ name: 1 })).map((p) => String(p._id))[0]
    const user = await M.User.create({ name: 'Manager', phone: '9000000202', role: 'PROPERTY_MANAGER', status: 'ACTIVE', organization: org })
    const { PERMISSIONS } = await import('../src/constants/permissions.js')
    await M.PropertyManagerAssignment.create({ manager: user._id, property: home, assignedBy: owner._id, status: 'ACTIVE', permissions: Object.values(PERMISSIONS) })
    who.manager = token(user)
    manager = String(user._id)
    const books = await M.User.create({ name: 'Accountant', phone: '9000000203', role: 'ACCOUNTANT', status: 'ACTIVE', organization: org })
    await M.Accountant.create({ organization: org, user: books._id, name: 'Accountant', phone: books.phone, properties: [home], addedBy: owner._id })
    people = { owner, manager: user, accountant: books }
    server = app.listen(0)
    await new Promise((resolve) => server.once('listening', resolve))
    base = `http://127.0.0.1:${server.address().port}`
    mock.timers.enable({ apis: ['Date'], now: realNow })
    goTo(`${LAST}-10`)
  })
  after(async () => {
    mock.timers.reset()
    Object.assign(console, originals)
    await new Promise((resolve) => server?.close(resolve))
    await mongoose?.connection.dropDatabase()
    await mongoose?.disconnect()
  })


  // What the three places say about a month. `cash` is what the manager holds; what they gave the owner is added back.
  const agree = async (month, want, step) => {
    const [dash, page, book] = await Promise.all([ok('owner', 'GET', `/dashboard/home?month=${month}`), ok('owner', 'GET', `/accounts/months/${home}/${month}`), ok('manager', 'GET', '/cash/book')])
    const f = page.figures
    const say = { rent: f.rent.total, spent: f.expensesTotal + f.salaries, held: f.held.SECURITY.end + f.held.ADVANCE.end + f.held.BOOKING.end }
    assert.deepEqual(say, { rent: want.rent, spent: want.spent, held: want.held }, `month end: ${step}`)
    assert.deepEqual([dash.collection.total, dash.expenses.total], [want.rent, want.spent], `dashboard: ${step}`)
    assert.equal(book.inHand, want.inHand, `cash: ${step}`)
    if (month === LAST) assert.equal(f.flow.CASH.in - f.flow.CASH.out, want.inHand + (want.given || 0), `cash of the month: ${step}`)
  }
  let tenant, cook, spent

  it('goes from moving in with part of the security to a closed and locked month', async () => {
    const today1 = `${LAST}-10`
    await ok('owner', 'PUT', `/cash/start/${manager}`, { day: today1, amount: 0 })
    await agree(LAST, { rent: 0, spent: 0, held: 0, inHand: 0 }, 'at the start')

    // Moving in: rent 6000 and 3000 of 5000 security in cash.
    const bed = await M.Bed.findOne({ property: home, status: 'AVAILABLE' })
    const booking = await ok('manager', 'POST', '/bookings', { propertyId: home, name: 'Mira Story', phone: '9100000201', gender: 'MALE', bedId: String(bed._id), roomId: String(bed.room), expectedMoveInDate: today1, monthlyRent: 6000, depositAmount: 5000 })
    await ok('manager', 'POST', `/bookings/${booking._id}/move-in`, { bedId: String(bed._id), moveInDate: today1, monthlyRent: 6000, firstMonthRent: 6000, dueDay: 5, depositAmount: 5000, depositNow: { amount: 3000, method: 'CASH' }, skipDetails: true })
    tenant = await M.Tenant.findOne({ name: 'Mira Story' })
    people.mira = await M.User.create({ name: 'Mira Story', phone: '9100000201', role: 'TENANT', status: 'ACTIVE', organization: org })
    await M.Tenant.updateOne({ _id: tenant._id }, { user: people.mira._id })
    await agree(LAST, { rent: 0, spent: 0, held: 3000, inHand: 3000 }, 'moved in')
    assert.equal((await ok('owner', 'GET', '/dashboard/home')).dues.total, 6000 + 2000, 'rent and the rest of the security are pending')

    const due = await M.RentDue.findOne({ tenant: tenant._id, billingMonth: LAST })
    await ok('manager', 'POST', '/payments', { rentDueId: String(due._id), amount: 6000, method: 'CASH', paymentDate: today1, verify: true })
    await agree(LAST, { rent: 6000, spent: 0, held: 3000, inHand: 9000 }, 'rent paid')

    spent = (await ok('manager', 'POST', '/expenses', { propertyId: home, category: 'GROCERY', amount: 800, paymentMethod: 'CASH', spentBy: `user:${manager}`, expenseDate: today1 })).expense
    await agree(LAST, { rent: 6000, spent: 800, held: 3000, inHand: 8200 }, 'expense')

    cook = await ok('owner', 'POST', '/employees', { propertyId: home, name: 'Cook Story', designation: 'Cook', salary: 2000, joinDate: `${LAST}-01` })
    const employeeId = String((cook.employee || cook)._id)
    await ok('owner', 'POST', '/payroll/adjustments', { employeeId, type: 'ADVANCE', amount: 500, date: today1, method: 'CASH', spentBy: `user:${manager}`, reason: 'Family need' })
    await agree(LAST, { rent: 6000, spent: 1300, held: 3000, inHand: 7700 }, 'salary advance')
    await ok('owner', 'POST', '/expenses', { propertyId: home, category: 'SALARY', salaryEmployee: employeeId, salaryMonth: LAST, amount: 700, paymentMethod: 'CASH', spentBy: `user:${manager}`, expenseDate: today1 })
    await agree(LAST, { rent: 6000, spent: 2000, held: 3000, inHand: 7000 }, 'salary')

    // The cash goes to the owner, who says it came.
    const { handover } = await ok('manager', 'POST', '/cash/handovers', { amount: 5000, day: today1 })
    await ok('owner', 'POST', `/cash/handovers/${handover._id}/answer`, { received: true })
    await agree(LAST, { rent: 6000, spent: 2000, held: 3000, inHand: 2000, given: 5000 }, 'handover')

    const end = await ok('manager', 'GET', `/end-of-day/${home}`)
    assert.deepEqual([end.collection.total, end.expenses.total], [9000, 2000])
    await ok('manager', 'POST', `/end-of-day/${home}/close`, { day: today1, counted: 2000 })

    // The rest of the security comes by UPI, later in the month.
    goTo(`${LAST}-20`)
    await ok('manager', 'POST', `/onboarding/${tenant._id}/deposit-payments`, { amount: 2000, method: 'UPI', reference: '512345600001', receivedOn: `${LAST}-20` })
    await agree(LAST, { rent: 6000, spent: 2000, held: 5000, inHand: 2000, given: 5000 }, 'rest of the security')
    assert.equal((await ok('owner', 'GET', '/dashboard/home')).dues.total, 0)

    // The accountant: checks, counts, reads the statement.
    goTo(lastOf(LAST))
    const left = (await ok('accountant', 'GET', `/accounts/expenses?month=${LAST}&filter=left`)).rows
    assert.equal(left.length, 3)
    await ok('accountant', 'POST', '/accounts/expenses/check', { items: left.map((r) => ({ id: r._id, mark: r.mark })) })
    await ok('accountant', 'POST', `/accounts/cash/${manager}/count`, { counted: 2000, seen: 2000 })
    const { account } = await ok('owner', 'POST', '/accounts/bank/accounts', { name: 'Main account' })
    await ok('accountant', 'POST', '/accounts/bank/statements', { accountId: account._id, from: `${LAST}-01`, to: lastOf(LAST), lines: [{ day: `${LAST}-20`, amount: 2000, out: false, refs: ['512345600001'] }] })
    const { rows } = await ok('accountant', 'GET', `/accounts/bank/lines?month=${LAST}&filter=all`)
    assert.deepEqual(rows.map((r) => [r.state, r.entries[0].kind]), [['MATCHED', 'SECURITY']])
    assert.equal((await ok('accountant', 'GET', `/accounts/bank/missing?month=${LAST}`)).rows.length, 0)

    // The month is over: sent, approved, locked.
    goTo(`${NOW}-02`)
    const page = await ok('accountant', 'GET', `/accounts/months/${home}/${LAST}`)
    assert.deepEqual([page.blockers, page.worth.filter((w) => w.key !== 'SALARIES')], [[], []])
    await ok('accountant', 'POST', `/accounts/months/${home}/${LAST}/send`)
    await ok('owner', 'POST', `/accounts/months/${home}/${LAST}/approve`)
    assert.equal((await call('owner', 'PUT', `/expenses/${spent._id}`, { amount: 1 })).status, 409)
    await agree(LAST, { rent: 6000, spent: 2000, held: 5000, inHand: 2000, given: 5000 }, 'closed')
  })

  it('goes on to the notice and the settlement, and the closed month stays as it was', async () => {
    goTo(`${NOW}-02`)
    const next = await M.RentDue.findOne({ tenant: tenant._id, billingMonth: NOW })
    if (!next) await M.RentDue.collection.insertOne({ ...(await M.RentDue.findOne({ tenant: tenant._id, billingMonth: LAST }).lean()), _id: new mongoose.Types.ObjectId(), billingMonth: NOW, dueDate: new Date(`${NOW}-05`), paidAmount: 0, status: 'PENDING', paidAt: null })
    const due = await M.RentDue.findOne({ tenant: tenant._id, billingMonth: NOW })
    await ok('manager', 'POST', '/payments', { rentDueId: String(due._id), amount: 6000, method: 'CASH', paymentDate: `${NOW}-02`, verify: true })
    await agree(NOW, { rent: 6000, spent: 0, held: 5000, inHand: 8000 }, 'the next rent')

    await ok('mira', 'POST', '/me/notice', { expectedMoveOutDate: new Date(Date.parse(`${NOW}-02`) + 31 * 86400000).toISOString().slice(0, 10), reason: 'New job' })
    await agree(NOW, { rent: 6000, spent: 0, held: 5000, inHand: 8000 }, 'notice')

    await ok('manager', 'POST', `/deposits/tenant/${tenant._id}/settle`, { deductions: [{ reason: 'Broken lamp', amount: 400 }], refundMethod: 'CASH' })
    await agree(NOW, { rent: 6000, spent: 0, held: 0, inHand: 8000 - 4600 }, 'settled')
    const f = (await ok('owner', 'GET', `/accounts/months/${home}/${NOW}`)).figures
    assert.deepEqual([f.kept.security, f.income, f.held.SECURITY.begin, f.held.SECURITY.back], [400, 6400, 5000, 4600])
    assert.deepEqual((await ok('owner', 'GET', `/accounts/months/${home}/${LAST}`)).changed, [])
  })
})
