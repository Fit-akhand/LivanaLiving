// End-to-end HTTP tests: bank statements, matching, month end and the locked month. All people are made up.
import { after, before, describe, it } from 'node:test'
import assert from 'node:assert/strict'

const given = process.env.E2E_MONGO_URI
const uri = given && (() => { const u = new URL(given); u.pathname = `${u.pathname}_phase9`; return u.toString() })()
const OWNER = { name: 'Month Test Owner', phone: '9000000401', email: 'owner@livana-phase9-e2e.test', password: 'test-password-only' }

const today = () => new Date(Date.now() + 5.5 * 3600000).toISOString().slice(0, 10)
const monthBack = (n) => { const [y, m] = today().split('-').map(Number); return new Date(Date.UTC(y, m - 1 - n, 1)).toISOString().slice(0, 7) }
const lastOf = (month) => new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5)), 0)).toISOString().slice(0, 10)

describe('Bank statement and month end', { skip: !uri && 'set E2E_MONGO_URI to run' }, () => {
  let server, base, mongoose, M, org, home, other, token, manager, ownerId, bank, n = 0
  const who = {}
  const originals = {}
  const [OLD, LAST, NOW] = [monthBack(2), monthBack(1), monthBack(0)] // LAST is the month that is closed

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
      JWT_SECRET: 'e2e-phase9-secret', ACCOUNTS_FROM: `${LAST}-01`, MONGODB_URI: uri, FRONTEND_URL: 'http://localhost:5173',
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
    ownerId = owner._id
    who.owner = token(owner)
    org = owner.organization
    await M.Property.collection.updateMany({}, { $set: { createdAt: new Date('2025-01-01') } })
    ;[home, other] = (await M.Property.find().sort({ name: 1 })).map((p) => String(p._id))
    const user = await M.User.create({ name: 'Manager', phone: '9000000402', role: 'PROPERTY_MANAGER', status: 'ACTIVE', organization: org })
    const { PERMISSIONS } = await import('../src/constants/permissions.js')
    await M.PropertyManagerAssignment.create({ manager: user._id, property: home, assignedBy: owner._id, status: 'ACTIVE', permissions: Object.values(PERMISSIONS) })
    who.manager = token(user)
    manager = String(user._id)
    for (const [key, phone] of [['accountant', '9000000403'], ['second', '9000000404']]) {
      const u = await M.User.create({ name: key, phone, role: 'ACCOUNTANT', status: 'ACTIVE', organization: org })
      await M.Accountant.create({ organization: org, user: u._id, name: key, phone, properties: [home], addedBy: owner._id })
      who[key] = token(u)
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

  const resident = async (name, months) => {
    n += 1
    const phone = String(9100000400 + n)
    const user = await M.User.create({ name, phone, email: `r${n}@livana-phase9-e2e.test`, passwordHash: 'x', role: 'TENANT', status: 'ACTIVE', organization: org })
    const tenant = await M.Tenant.create({ organization: org, property: home, user: user._id, name, phone, email: user.email, gender: 'MALE', moveInDate: new Date('2026-01-01'), status: 'ACTIVE' })
    who[name] = token(user)
    const dues = {}
    for (const billingMonth of months) {
      const { insertedId } = await M.RentDue.collection.insertOne({ organization: org, property: new mongoose.Types.ObjectId(home), tenant: tenant._id, allocation: new mongoose.Types.ObjectId(), rentPlan: new mongoose.Types.ObjectId(), billingMonth, dueDate: new Date(`${billingMonth}-05`), amount: 5000, paidAmount: 0, status: 'PENDING', createdAt: new Date() })
      dues[billingMonth] = String(insertedId)
    }
    return { id: String(tenant._id), dues }
  }
  const pay = (rentDueId, extra = {}) => ok('manager', 'POST', '/payments', { rentDueId, amount: 1000, method: 'CASH', paymentDate: `${LAST}-10`, verify: true, ...extra })
  const spendBody = (extra = {}) => ({ propertyId: home, category: 'GROCERY', amount: 100, paymentMethod: 'CASH', spentBy: `user:${manager}`, expenseDate: `${LAST}-10`, ...extra })
  const spend = async (extra) => (await ok('owner', 'POST', '/expenses', spendBody(extra))).expense
  const online = (amount, day, ref, extra = {}) => spend({ amount, expenseDate: day, paymentMethod: 'UPI', spentBy: undefined, ...(ref ? { transactionNumber: ref } : {}), ...extra })
  const checkAll = async () => {
    const { rows } = await ok('accountant', 'GET', `/accounts/expenses?month=${LAST}&filter=left`)
    if (rows.length) await ok('accountant', 'POST', '/accounts/expenses/check', { items: rows.map((r) => ({ id: r._id, mark: r.mark })) })
  }
  const line = (day, amount, refs = [], out = true) => ({ day, amount, out, refs })
  const statement = (lines, extra = {}) => ({ accountId: bank, from: `${LAST}-01`, to: lastOf(LAST), lines, ...extra })
  const lines = async (query = '&filter=all', as = 'accountant') => (await ok(as, 'GET', `/accounts/bank/lines?month=${LAST}${query}`)).rows
  const of = (rows, amount) => rows.find((r) => r.amount === amount)
  const month = (as = 'accountant', m = LAST) => ok(as, 'GET', `/accounts/months/${home}/${m}`)
  const step = (as, action, body = {}, m = LAST) => call(as, 'POST', `/accounts/months/${home}/${m}/${action}`, body)

  describe('bank', () => {
    it('keeps an account by name only, and only the owner adds one', async () => {
      assert.equal((await call('accountant', 'POST', '/accounts/bank/accounts', { name: 'Main account' })).status, 403)
      assert.equal((await call('manager', 'GET', '/accounts/bank/accounts')).status, 403)
      assert.equal((await call('owner', 'POST', '/accounts/bank/accounts', { name: 'Bank 1234 5678 901' })).status, 400, 'a number is refused')
      bank = (await ok('owner', 'POST', '/accounts/bank/accounts', { name: 'Main account' })).account._id
      assert.equal((await call('owner', 'POST', '/accounts/bank/accounts', { name: 'main account' })).status, 409)
    })

    it('reads each line once, also from the same file again, from overlapping days and from two people at once', async () => {
      const first = [line(`${LAST}-02`, 50), line(`${LAST}-02`, 50), line(`${LAST}-03`, 70, ['412345678901'], false)]
      const both = await Promise.all(['accountant', 'owner'].map((as) => call(as, 'POST', '/accounts/bank/statements', statement(first, { to: `${LAST}-05` }))))
      assert.deepEqual(both.map((r) => r.status), [201, 201])
      assert.equal(await M.BankLine.countDocuments(), 3, 'two equal lines of one file are two lines')
      const again = await ok('accountant', 'POST', '/accounts/bank/statements', statement(first, { to: `${LAST}-05` }))
      assert.deepEqual([again.added, again.already, await M.BankStatement.countDocuments()], [0, 3, 1])
      const wider = await ok('accountant', 'POST', '/accounts/bank/statements', statement([first[2], line(`${LAST}-06`, 90)], { from: `${LAST}-03`, to: `${LAST}-07` }))
      assert.deepEqual([wider.added, wider.already], [1, 1])
      // Removing the first statement leaves the line that the second one has too.
      const [old] = await M.BankStatement.find({ to: `${LAST}-05` })
      assert.equal((await ok('accountant', 'DELETE', `/accounts/bank/statements/${old._id}`)).removed, 2)
      assert.deepEqual((await M.BankLine.find().sort({ day: 1 })).map((l) => l.amount), [70, 90])
      for (const s of await M.BankStatement.find()) await ok('owner', 'DELETE', `/accounts/bank/statements/${s._id}`)
      assert.equal(await M.BankLine.countDocuments(), 0)
    })

    it('refuses more than 1,000 lines, days outside the statement and anything the bank wrote', async () => {
      const many = Array.from({ length: 1001 }, () => line(`${LAST}-02`, 1))
      assert.equal((await call('accountant', 'POST', '/accounts/bank/statements', statement(many))).status, 400)
      assert.equal((await call('accountant', 'POST', '/accounts/bank/statements', statement([line(`${OLD}-02`, 1)]))).status, 400)
      assert.equal((await call('accountant', 'POST', '/accounts/bank/statements', statement([{ ...line(`${LAST}-02`, 1), narration: 'UPI SOMEONE' }]))).status, 400)
    })

    it('finds matched, different, explained and missing lines', async () => {
      const ravi = await resident('Ravi Bank', [LAST])
      // One transfer that paid rent and security.
      await pay(ravi.dues[LAST], { amount: 3000, method: 'UPI', transactionReference: '000512345678901' })
      await ok('manager', 'POST', `/onboarding/${ravi.id}/deposit-payments`, { amount: 2000, method: 'UPI', reference: '512345678901', receivedOn: `${LAST}-10` })
      await online(800, `${LAST}-11`, 'abcn612345')
      await online(450, `${LAST}-12`, '612345000001') // the bank says 500
      await online(333, `${LAST}-13`) // no number: only likely
      await online(222, `${LAST}-14`, '999999000001') // never in the bank
      await online(111, `${OLD}-02`, '712345') // a short number, too long ago
      await spend({ amount: 999, expenseDate: `${LAST}-14` }) // cash is never in the bank
      await ok('accountant', 'POST', '/accounts/bank/statements', statement([
        line(`${LAST}-10`, 5000, ['512345678901'], false), line(`${LAST}-11`, 800, ['ABCN612345']), line(`${LAST}-12`, 500, ['612345000001']),
        line(`${LAST}-15`, 333), line(`${LAST}-20`, 111, ['712345']), line(`${LAST}-21`, 60, [], false),
      ]))
      const rows = await lines()
      assert.deepEqual(rows.map((r) => [r.amount, r.state]), [[5000, 'MATCHED'], [800, 'MATCHED'], [500, 'DIFFERENT'], [333, 'MISSING'], [111, 'MISSING'], [60, 'MISSING']])
      assert.deepEqual(of(rows, 5000).entries.map((e) => [e.kind, e.amount]).sort(), [['RENT', 3000], ['SECURITY', 2000]])
      assert.equal(of(rows, 500).entriesTotal, 450)
      assert.deepEqual(of(rows, 333).likely.map((e) => e.amount), [333])
      assert.equal((await call('accountant', 'PUT', `/accounts/bank/lines/${of(rows, 60)._id}/reason`, { reason: 'OTHER' })).status, 400)
      await ok('accountant', 'PUT', `/accounts/bank/lines/${of(rows, 60)._id}/reason`, { reason: 'INTEREST' })
      assert.equal(of(await lines(), 60).state, 'EXPLAINED')
      const missing = await ok('accountant', 'GET', `/accounts/bank/missing?month=${LAST}`)
      assert.deepEqual(missing.rows.map((r) => r.amount).sort(), [222, 333])
      assert.equal((await ok('accountant', 'GET', `/accounts/home?month=${LAST}`)).bank.open, 3)
    })

    it('lets a person choose entries that add up, never one entry for two lines', async () => {
      const [a, b] = [await online(100, `${LAST}-16`), await online(233, `${LAST}-17`)]
      const target = of(await lines(), 333)
      const choices = (await ok('accountant', 'GET', `/accounts/bank/lines/${target._id}/entries`)).entries
      assert.equal(choices[0].amount, 333, 'the nearest amount first')
      const choose = (id, ids, as = 'accountant') => call(as, 'PUT', `/accounts/bank/lines/${id}/entries`, { keys: ids.map((x) => `expense:${x}`) })
      assert.equal((await choose(target._id, [a._id])).status, 400, 'must equal the line')
      assert.equal((await choose(target._id, [a._id, b._id])).status, 200)
      assert.equal(of(await lines(), 333).state, 'MATCHED')
      // 1,100 = 100 + 1,000: the 100 is taken.
      const c = await online(1000, `${LAST}-17`)
      await ok('accountant', 'POST', '/accounts/bank/statements', statement([line(`${LAST}-18`, 1100), line(`${LAST}-18`, 1000), line(`${LAST}-19`, 1000.0)], { from: `${LAST}-18`, to: `${LAST}-19` }))
      const rows = await lines()
      assert.equal((await choose(of(rows, 1100)._id, [a._id, c._id])).status, 409)
      const two = rows.filter((r) => r.amount === 1000)
      const tries = await Promise.all(two.map((r) => choose(r._id, [c._id])))
      assert.deepEqual(tries.map((t) => t.status).sort(), [200, 409], 'two people at once')
      // The entry changes later: the line opens again.
      await ok('owner', 'PUT', `/expenses/${b._id}`, { amount: 234 })
      assert.deepEqual([of(await lines(), 333).state, of(await lines(), 333).reopened], ['MISSING', true])
      await ok('owner', 'PUT', `/expenses/${b._id}`, { amount: 233 })
      assert.equal(of(await lines(), 333).state, 'MATCHED')
    })

    it('asks "in the app, not in the bank" only for days every account has a statement for', async () => {
      const second = (await ok('owner', 'POST', '/accounts/bank/accounts', { name: 'Second account' })).account._id
      const missing = () => ok('accountant', 'GET', `/accounts/bank/missing?month=${LAST}`)
      assert.deepEqual([(await missing()).rows.length, (await missing()).uncovered], [0, ['Second account']])
      await ok('owner', 'PATCH', `/accounts/bank/accounts/${second}`, { on: false })
      assert.ok((await missing()).rows.length)
    })

    it('hides entries of a property the accountant does not have, and lets a line be asked about', async () => {
      await online(4321, `${LAST}-22`, '888888000001', { propertyId: other })
      await ok('owner', 'POST', '/accounts/bank/statements', statement([line(`${LAST}-22`, 4321, ['888888000001'])], { from: `${LAST}-22`, to: `${LAST}-22` }))
      const mine = of(await lines(), 4321)
      assert.deepEqual([mine.state, mine.entries[0].hidden, mine.entries[0].name], ['MATCHED', true, undefined])
      assert.equal(of(await lines('&filter=all', 'owner'), 4321).entries[0].kind, 'EXPENSE')
      const { question } = await ok('accountant', 'POST', '/account-questions', { about: 'BANK_LINE', bankLineId: of(await lines(), 111)._id, text: 'What is this?' })
      assert.match(question.subject, /Bank line ₹111 out/)
      assert.equal(of(await lines(), 111).questions, 1)
    })
  })

  describe('month end', () => {
    let asha, expense, advance, cashPayment, bookingId, staff

    it('adds up the month without counting anything twice', async () => {
      asha = await resident('Asha Month', [OLD, LAST, NOW])
      cashPayment = await pay(asha.dues[LAST], { amount: 2000 })
      await pay(asha.dues[OLD], { amount: 700 }) // older rent, paid in this month
      await pay(asha.dues[NOW], { amount: 300 }) // coming rent
      await ok('manager', 'PUT', `/deposits/tenant/${asha.id}`, { amount: 6000, agreedAmount: 6000, receivedOn: `${OLD}-20`, method: 'CASH' })
      // An advance taken in the month: the server uses it for rent today, which is a later month's income.
      ;({ advance } = await ok('manager', 'POST', '/advances', { tenantId: asha.id, amount: 9000, method: 'CASH', receivedOn: `${LAST}-12`, forMonth: LAST }))
      await ok('manager', 'POST', `/advances/${advance._id}/return`, { amount: 500, method: 'CASH', returnedOn: `${LAST}-25` })
      // Security that paid rent, and a settlement that kept some, both in the month.
      const gone = await resident('Gone Resident', [LAST])
      await ok('manager', 'PUT', `/deposits/tenant/${gone.id}`, { amount: 4000, agreedAmount: 4000, receivedOn: `${LAST}-02`, method: 'CASH' })
      const p = await M.Payment.create({ organization: org, property: home, tenant: gone.id, rentDue: gone.dues[LAST], amount: 1000, method: 'CASH', paymentDate: new Date(`${LAST}-20T06:00:00Z`), status: 'VERIFIED', recordedBy: manager, verifiedBy: manager, notes: 'Adjusted from security deposit: agreed' })
      assert.ok(p)
      await M.Deposit.updateOne({ tenant: gone.id }, { $inc: { adjusted: 1000 } })
      await M.Deposit.updateOne({ tenant: gone.id }, { $set: { status: 'SETTLED', settlement: { settledOn: `${LAST}-26`, rentAdjusted: 0, forfeited: 0, deductions: [], deductionsTotal: 800, refundAmount: 2200, refundMethod: 'CASH', stillOwed: 0 } } })
      // A booking token taken in the month; the move-in is today, so it is only held.
      const bed = await M.Bed.findOne({ property: home, status: 'AVAILABLE' })
      const booking = await ok('manager', 'POST', '/bookings', { propertyId: home, name: 'Token Guest', phone: '9100000499', gender: 'MALE', bedId: String(bed._id), roomId: String(bed.room), expectedMoveInDate: today(), monthlyRent: 5000, depositAmount: 4000, amount: 1500, receipt: { amount: 1500, method: 'CASH' } })
      bookingId = booking._id
      await M.Booking.updateOne({ _id: bookingId }, { $set: { 'receipts.0.receivedOn': `${LAST}-28` } })
      const token = await ok('owner', 'POST', `/bookings/${bookingId}/move-in`, { bedId: String(bed._id), moveInDate: today(), monthlyRent: 5000, firstMonthRent: 5000, dueDay: 5, depositAmount: 1000, skipDetails: true, markVerified: true })
      assert.ok(token)

      const before = await month()
      const f = before.figures
      assert.deepEqual([f.rent.thisMonth, f.rent.older, f.rent.coming], [3000 + 2000 + 1000, 700, 300])
      assert.deepEqual(f.held.SECURITY, { begin: 6000, received: 2000 + 4000, fromBooking: 0, toSecurity: 0, used: 1000, back: 2200, kept: 800, end: 8000 })
      assert.deepEqual([f.held.ADVANCE.received, f.held.ADVANCE.back, f.held.ADVANCE.used, f.held.ADVANCE.end], [9000, 500, 0, 8500])
      assert.deepEqual([f.held.BOOKING.received, f.held.BOOKING.end], [1500, 1500])
      assert.deepEqual(f.kept, { security: 800, booking: 0 })
      const adds = (x) => {
        const moved = Object.values(x.flow).reduce((t, w) => t + w.in - w.out, 0)
        const held = Object.values(x.held).reduce((t, h) => t + h.end - h.begin, 0)
        assert.equal(Math.round(moved * 100), Math.round((x.left + held - x.elsewhere) * 100), 'money in - money out = left + held more')
      }
      adds(f)
      const now = (await month('accountant', NOW)).figures
      adds(now)
      assert.equal(now.held.BOOKING.begin, 1500)
      assert.equal(now.held.BOOKING.end, 0)
      assert.equal(now.held.SECURITY.begin, f.held.SECURITY.end, 'a month begins with what the last one ended with')
      adds((await month('accountant', OLD)).figures)
    })

    it('says what must be done first', async () => {
      expense = await spend({ amount: 640, expenseDate: `${LAST}-09` })
      const waiting = await M.Payment.create({ organization: org, property: home, tenant: asha.id, rentDue: asha.dues[LAST], amount: 10, method: 'CASH', paymentDate: new Date(`${LAST}-15T06:00:00Z`), status: 'PENDING', recordedBy: manager })
      assert.deepEqual((await month()).blockers.map((b) => b.key), ['EXPENSES', 'PAYMENTS'])
      assert.equal((await step('accountant', 'send')).status, 409)
      await checkAll()
      await ok('manager', 'POST', `/payments/${waiting._id}/reject`, { notes: 'Not received' })
      const page = await month()
      assert.deepEqual([page.blockers, page.maySend], [[], true])
      assert.ok(page.worth.some((w) => w.key === 'LINES'))
      assert.deepEqual((await month('accountant', NOW)).blockers.map((b) => b.key).filter((k) => ['RUNNING', 'ORDER'].includes(k)), ['RUNNING', 'ORDER'])
      assert.equal((await month('accountant', OLD)).blockers[0].key, 'TOO_EARLY')
      assert.equal((await step('owner', 'send')).status, 403)
      assert.equal((await step('manager', 'send')).status, 403)
      assert.equal((await call('accountant', 'GET', `/accounts/months/${other}/${LAST}`)).status, 403)
      staff = await ok('owner', 'POST', '/employees', { propertyId: home, name: 'Cook Test', designation: 'Cook', salary: 3000, joinDate: '2026-01-01' })
    })

    it('goes from the accountant to the owner and back, and only one of two sends wins', async () => {
      const tries = await Promise.all(['accountant', 'second'].map((as) => step(as, 'send')))
      assert.deepEqual(tries.map((t) => t.status).sort(), [200, 409])
      assert.equal((await M.MonthClose.findOne({ month: LAST })).history.length, 1)
      assert.equal((await step('owner', 'take-back')).status, 403)
      assert.equal((await step('accountant', 'take-back')).status, 200)
      assert.equal((await step('owner', 'approve')).status, 409, 'nothing is waiting')
      assert.equal((await step('accountant', 'send')).status, 200)
      assert.equal((await step('owner', 'send-back', {})).status, 400, 'a note is needed')
      assert.equal((await step('owner', 'send-back', { note: 'Look at the milk' })).status, 200)
      assert.equal((await step('accountant', 'send')).status, 200)
      assert.equal((await step('accountant', 'approve')).status, 403)
      assert.equal((await step('owner', 'approve')).status, 200)
      assert.equal((await step('accountant', 'take-back')).status, 409)
      const page = await month('owner')
      assert.deepEqual([page.status, page.mayOpen, page.changed], ['CLOSED', true, []])
      assert.deepEqual(page.history.map((h) => h.action), ['APPROVED', 'SENT', 'SENT_BACK', 'SENT', 'TAKEN_BACK', 'SENT'])
    })

    it('refuses every kind of money in the closed month, and leaves nothing behind', async () => {
      const count = async () => JSON.stringify(await Promise.all(['Payment', 'Deposit', 'Advance', 'Booking', 'Expense', 'PayrollAdjustment', 'Tenant', 'RentDue'].map(async (name) => [name, await M[name].countDocuments()])))
      const inside = `${LAST}-10`
      const newcomer = await resident('New Comer', [NOW])
      const unpaid = await resident('Un Paid', [NOW])
      const [bed, free] = await M.Bed.find({ property: home, status: 'AVAILABLE' }).limit(2)
      const today1 = await spend({ amount: 55, expenseDate: today() })
      const todays = await pay(newcomer.dues[NOW], { amount: 100, paymentDate: today() })
      await ok('manager', 'PUT', `/deposits/tenant/${newcomer.id}`, { amount: 1000, agreedAmount: 3000, receivedOn: today(), method: 'CASH' })
      const adv = (await ok('manager', 'POST', '/advances', { tenantId: newcomer.id, amount: 20000, method: 'CASH', receivedOn: today() })).advance
      await M.PaymentSettings.create({ organization: org, property: home, isEnabled: true, upiId: 'made-up@test', accountName: 'Made Up' }).catch(() => {})
      const open = await ok('manager', 'POST', '/bookings', { propertyId: home, name: 'Open Guest', phone: '9100000498', gender: 'MALE', bedId: String(bed._id), roomId: String(bed.room), expectedMoveInDate: today(), monthlyRent: 5000, depositAmount: 4000, amount: 1500 })
      await ok('owner', 'POST', '/payroll/generate', { month: LAST })
      const salary = await M.Payroll.findOne({ month: LAST, property: home, status: 'DRAFT' })
      const bill = await M.Expense.findOneAndUpdate({ _id: expense._id }, { $push: { bills: { file: { storage: 'db', key: 'made-up' }, mimeType: 'image/png' } } }, { returnDocument: 'after' })
      const paymentId = cashPayment.payment?._id || cashPayment._id
      const todaysId = todays.payment?._id || todays._id
      const before = await count()
      const routes = {
        'rent': ['manager', 'POST', '/payments', { rentDueId: unpaid.dues[NOW], amount: 100, method: 'CASH', paymentDate: inside, verify: true }],
        'rent for many months': ['manager', 'POST', '/payments/collect-many', { tenantId: unpaid.id, amount: 100, method: 'CASH', paymentDate: inside, verify: true }],
        'a correction inside the month': ['manager', 'PATCH', `/payments/${paymentId}/correct`, { amount: 1 }],
        'a correction out of the month': ['manager', 'PATCH', `/payments/${paymentId}/correct`, { paymentDate: today() }],
        'a correction into the month': ['manager', 'PATCH', `/payments/${todaysId}/correct`, { paymentDate: inside }],
        'security': ['manager', 'PUT', `/deposits/tenant/${newcomer.id}`, { amount: 2000, agreedAmount: 3000, receivedOn: inside, method: 'CASH' }],
        'more security': ['manager', 'POST', `/onboarding/${newcomer.id}/deposit-payments`, { amount: 500, method: 'CASH', receivedOn: inside }],
        'an advance': ['manager', 'POST', '/advances', { tenantId: newcomer.id, amount: 500, method: 'CASH', receivedOn: inside }],
        'an advance moved in': ['manager', 'PATCH', `/advances/${adv._id}`, { receivedOn: inside }],
        'an advance moved out': ['manager', 'PATCH', `/advances/${advance._id}`, { receivedOn: today() }],
        'an advance cancelled': ['manager', 'PATCH', `/advances/${advance._id}`, { amount: 9500 }],
        'an advance given back': ['manager', 'POST', `/advances/${advance._id}/return`, { amount: 1, method: 'CASH', returnedOn: `${LAST}-27` }],
        'an expense': ['owner', 'POST', '/expenses', spendBody()],
        'an expense changed': ['owner', 'PUT', `/expenses/${expense._id}`, { amount: 1 }],
        'an expense moved out': ['owner', 'PUT', `/expenses/${expense._id}`, { expenseDate: today() }],
        'an expense moved in': ['owner', 'PUT', `/expenses/${today1._id}`, { expenseDate: inside }],
        'an expense cancelled': ['owner', 'POST', `/expenses/${expense._id}/void`, { reason: 'Wrong entry' }],
        'a bill taken off': ['owner', 'DELETE', `/expenses/${expense._id}/bills/${bill.bills[0]._id}`],
        'a check taken back': ['accountant', 'POST', `/accounts/expenses/${expense._id}/uncheck`, {}],
        'a salary': ['owner', 'POST', `/payroll/${salary._id}/pay`, { method: 'CASH', paidOn: inside, spentBy: `user:${manager}` }],
        'a salary advance': ['owner', 'POST', '/payroll/adjustments', { employeeId: String((staff.employee || staff)._id), type: 'ADVANCE', amount: 100, date: inside, method: 'CASH', spentBy: `user:${manager}` }],
        'a resident added with old money': ['owner', 'POST', '/allocations/existing', { bedId: String(free._id), name: 'Old Hand', phone: '9100000497', gender: 'MALE', moveInDate: inside, monthlyRent: 5000, makeAgreement: false, security: { amount: 5000, receivedOn: inside, method: 'CASH' }, rent: { mode: 'UNPAID', fromMonth: LAST } }],
        'a booking token': ['manager', 'POST', `/bookings/${open._id}/receipts`, { amount: 500, method: 'CASH', receivedOn: inside }],
      }
      for (const [what, args] of Object.entries(routes)) {
        const result = await call(...args)
        // A booking token is always dated today, whatever is sent.
        if (what === 'a booking token') { assert.ok(result.status === 400 || result.status < 300, what); continue }
        assert.equal(result.status, 409, `${what}: ${result.status} ${result.message} ${JSON.stringify(result.errors || '')}`)
        assert.match(result.message, /sent or closed/, what)
      }
      assert.equal(await count(), before, 'nothing was added or half done')
      assert.equal((await M.Payroll.findById(salary._id)).status, 'DRAFT')
      assert.equal((await M.Bed.findById(free._id)).status, 'AVAILABLE')

      // The resident is told what to do instead.
      const said = await call('Un Paid', 'POST', '/payments/tenant', { rentDueId: unpaid.dues[NOW], amount: 100, method: 'UPI', transactionReference: '333333000001', paymentDate: inside })
      assert.match(said.message, /give the payment to your manager/)
      // Today is open, also for the same people.
      await ok('manager', 'POST', `/onboarding/${newcomer.id}/deposit-payments`, { amount: 500, method: 'CASH', receivedOn: today() })
      assert.deepEqual((await month('owner')).changed, [])
    })

    it('still lets someone move in today whose token came in the closed month', async () => {
      const [bed] = await M.Bed.find({ property: home, status: 'AVAILABLE' }).skip(3).limit(1)
      const booking = await ok('manager', 'POST', '/bookings', { propertyId: home, name: 'Early Token', phone: '9100000496', gender: 'MALE', bedId: String(bed._id), roomId: String(bed.room), expectedMoveInDate: today(), monthlyRent: 5000, depositAmount: 4000, amount: 1500, receipt: { amount: 1500, method: 'CASH' } })
      await M.Booking.collection.updateOne({ _id: new mongoose.Types.ObjectId(booking._id) }, { $set: { 'receipts.0.receivedOn': `${LAST}-28` } })
      await ok('owner', 'POST', `/bookings/${booking._id}/move-in`, { bedId: String(bed._id), moveInDate: today(), monthlyRent: 5000, firstMonthRent: 5000, dueDay: 5, depositAmount: 1000, skipDetails: true, markVerified: true })
      await M.Booking.collection.updateOne({ _id: new mongoose.Types.ObjectId(booking._id) }, { $set: { 'receipts.0.receivedOn': today() } }) // back, so the closed month keeps its figures
    })

    it('locks every way of writing to the money models, not only the pages', async () => {
      const locked = /sent or closed/
      const at = new Date(`${LAST}-10T06:00:00Z`)
      const doc = { organization: org, property: home, category: 'GROCERY', amount: 5, paymentMethod: 'CASH', expenseDate: at, recordedBy: manager }
      await assert.rejects(M.Expense.create(doc), locked)
      await assert.rejects(M.Expense.insertMany([doc]), locked)
      await assert.rejects(M.Expense.updateOne({ _id: expense._id }, { $set: { amount: 5 } }), locked)
      await assert.rejects(M.Expense.updateMany({ _id: expense._id }, { status: 'VOIDED' }), locked)
      await assert.rejects(M.Expense.findByIdAndUpdate(expense._id, { $inc: { amount: 5 } }), locked)
      await assert.rejects(M.Expense.deleteOne({ _id: expense._id }), locked)
      await assert.rejects((await M.Expense.findById(expense._id)).deleteOne(), locked)
      await assert.rejects(M.Expense.bulkWrite([{ insertOne: { document: doc } }]), /bulk/)
      await assert.rejects(M.Deposit.updateOne({ tenant: asha.id }, { $push: { receipts: { amount: 5, method: 'CASH', receivedOn: `${LAST}-10` } } }), locked)
      await assert.rejects(M.Advance.findOneAndDelete({ _id: advance._id }), locked)
      await assert.rejects(M.Booking.updateOne({ _id: bookingId }, { $set: { receipts: [] } }), locked)
      await M.Expense.updateOne({ _id: expense._id }, { $set: { receiptUrl: null } }) // not money
      await M.Expense.create({ ...doc, property: other }) // another property is not closed
    })

    it('shows it when a figure is not what it was when sent', async () => {
      await M.Expense.collection.updateOne({ _id: new mongoose.Types.ObjectId(expense._id) }, { $set: { amount: 650 } })
      const { changed } = await month('owner')
      assert.deepEqual(changed.find((c) => c.path === 'expenses.GROCERY').to - changed.find((c) => c.path === 'expenses.GROCERY').from, 10)
      await M.Expense.collection.updateOne({ _id: new mongoose.Types.ObjectId(expense._id) }, { $set: { amount: 640 } })
    })

    it('gives the CA an Excel that adds up, without phone or ID numbers', async () => {
      await M.Expense.collection.updateOne({ _id: new mongoose.Types.ObjectId(expense._id) }, { $set: { description: 'Shop 9876543210 id 1234 5678 9012' } })
      const response = await raw('accountant', 'GET', `/accounts/months/${home}/${LAST}/excel`)
      assert.equal(response.status, 200)
      assert.equal((await raw('manager', 'GET', `/accounts/months/${home}/${LAST}/excel`)).status, 403)
      const buffer = Buffer.from(await response.arrayBuffer())
      const { readSheet } = await import('../src/utils/sheetFile.js')
      const rows = new Map(readSheet(buffer).rows.map((r) => [String(r.cells[0]).trim(), r.cells[1]]))
      const f = (await month('owner')).figures
      assert.deepEqual([rows.get('Total income'), rows.get('What is left'), rows.get('Security held at the end')], [f.income, f.left, f.held.SECURITY.end])
      const zlib = await import('node:zlib')
      let text = ''
      for (let i = 0; i < buffer.length - 4; i++) if (buffer.readUInt32LE(i) === 0x04034b50) { const start = i + 30 + buffer.readUInt16LE(i + 26) + buffer.readUInt16LE(i + 28); text += zlib.inflateRawSync(buffer.subarray(start, start + buffer.readUInt32LE(i + 18))).toString() }
      for (const name of ['Summary', 'Rent received', 'Rent bills', 'Expenses', 'Salaries', 'Security and advance', 'Held at month end']) assert.ok(text.includes(`name="${name}"`), name)
      assert.ok(!/98765|5678 9012|91000004/.test(text))
    })

    it('opens a closed month again only for the owner, with a reason, the latest first', async () => {
      const later = await M.MonthClose.create({ organization: org, property: home, month: NOW, status: 'CLOSED' })
      assert.equal((await step('accountant', 'open', { note: 'Please' })).status, 403)
      assert.equal((await step('owner', 'open', {})).status, 400)
      assert.equal((await step('owner', 'open', { note: 'One bill missing' })).status, 409, 'a later month is closed')
      await later.deleteOne()
      assert.equal((await step('owner', 'open', { note: 'One bill missing' })).status, 200)
      await ok('owner', 'PUT', `/expenses/${expense._id}`, { amount: 641 })
      assert.equal((await month('owner')).history[0].note, 'One bill missing')
    })
  })
})
