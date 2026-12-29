// End-to-end HTTP tests: who paid an expense, its bill, its changes, and what a total is made of. All people are made up.
import { after, before, describe, it } from 'node:test'
import assert from 'node:assert/strict'

const given = process.env.E2E_MONGO_URI
const uri = given && (() => { const u = new URL(given); u.pathname = `${u.pathname}_phase5`; return u.toString() })()
const OWNER = { name: 'List Test Owner', phone: '9000000801', email: 'owner@livana-phase5-e2e.test', password: 'test-password-only' }

describe('Expenses: payer, bill, breakdown', { skip: !uri && 'set E2E_MONGO_URI to run' }, () => {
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
  let token, manager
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
      JWT_SECRET: 'e2e-phase5-secret', MONGODB_URI: uri, FRONTEND_URL: 'http://localhost:5173',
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

    const all = ['VIEW_EXPENSES', 'ADD_EXPENSES', 'EDIT_EXPENSES', 'REMOVE_EXPENSES', 'MANAGE_PAYROLL', 'VIEW_STAFF']
    for (const [key, phone, permissions] of [['manager', '9000000802', all], ['plain', '9000000803', ['VIEW_TENANTS']]]) {
      const user = await M.User.create({ name: key, phone, role: 'PROPERTY_MANAGER', status: 'ACTIVE', organization: org })
      await M.PropertyManagerAssignment.create({ manager: user._id, property: home, assignedBy: owner._id, status: 'ACTIVE', permissions })
      who[key] = token(user)
      if (key === 'manager') manager = `user:${user._id}`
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

  const spend = (as, extra) => call(as, 'POST', '/expenses', { propertyId: home, category: 'MAINTENANCE', amount: 700, paymentMethod: 'UPI', expenseDate: today(), ...extra })
  const saved = async (...args) => { const r = await spend(...args); assert.equal(r.status, 201, r.message); return r.data.expense }
  const read = async (id, as = 'owner') => (await ok(as, 'GET', `/expenses/${id}`)).expense
  const PDF = Buffer.from('%PDF-1.4 a made-up bill')
  let people, online

  it('writes the set name on online payments, and nobody can type it', async () => {
    const early = await saved('manager', {})
    assert.deepEqual([early.paidBy, early.payerKey], [null, 'none'], 'no name set yet: saved, not written')

    assert.equal((await call('manager', 'PUT', '/finance-settings', { onlinePayerName: 'Someone' })).status, 403, 'only the owner sets it')
    await ok('owner', 'PUT', '/finance-settings', { onlinePayerName: 'Test Company' })
    for (const paymentMethod of ['UPI', 'BANK_TRANSFER', 'CARD']) {
      online = await saved('manager', { paymentMethod, spentBy: manager, transactionNumber: ' T-100 ' })
      assert.deepEqual([online.paidBy.kind, online.paidBy.name, online.transactionNumber], ['ONLINE', 'Test Company', 'T-100'], paymentMethod)
    }
    assert.equal((await read(early._id)).paidBy, null, 'an older entry is not guessed')
    await ok('owner', 'PUT', `/expenses/${early._id}`, { amount: 710 })
    assert.equal((await read(early._id)).paidBy, null, 'nor on another change')
    await ok('owner', 'PUT', `/expenses/${early._id}`, { spentBy: 'online' })
    assert.equal((await read(early._id)).paidBy.name, 'Test Company', 'unless someone asks for it')

    // A new name later leaves what was written.
    await ok('owner', 'PUT', '/finance-settings', { onlinePayerName: 'New Test Company' })
    assert.equal((await read(online._id)).paidBy.name, 'Test Company')
    await ok('owner', 'PUT', '/finance-settings', { onlinePayerName: 'Test Company' })
  })

  it('asks who spent the cash: owner, manager or employee of that property', async () => {
    const other = (await M.Property.find({ _id: { $ne: home } }).limit(1))[0]
    const hire = async (property, name) => `employee:${(await M.Employee.create({ organization: org, property, name, designation: 'Cook', salary: 9000, joinDate: today() }))._id}`
    const cook = await hire(home, 'Cook Test')
    const stranger = await hire(other._id, 'Other Cook')
    const choices = await ok('manager', 'GET', `/expenses/payers?propertyId=${home}`)
    people = choices.people
    assert.equal(choices.online, 'Test Company')
    assert.deepEqual(people.map((p) => p.kind).filter((k) => k !== 'MANAGER'), ['OWNER', 'EMPLOYEE'])
    assert.ok(people.some((p) => p.id === cook) && !people.some((p) => p.id === stranger))
    assert.equal((await call('manager', 'GET', `/expenses/payers?propertyId=${other._id}`)).status, 403)
    assert.equal((await call('plain', 'GET', `/expenses/payers?propertyId=${home}`)).status, 403)

    const refused = await spend('manager', { paymentMethod: 'CASH' })
    assert.deepEqual([refused.status, refused.message], [400, 'Choose who spent the cash.'])
    assert.equal((await spend('manager', { paymentMethod: 'CASH', spentBy: stranger })).status, 400)
    const cash = await saved('owner', { paymentMethod: 'CASH', spentBy: manager, transactionNumber: 'T-1', amount: 450 })
    assert.deepEqual([cash.paidBy.kind, cash.paidBy.name, cash.transactionNumber], ['MANAGER', 'manager', null])

    // Their own card counts what they spent, whoever entered it.
    const { managers } = await ok('owner', 'GET', '/managers/cards')
    assert.equal(managers.find((m) => `user:${m._id}` === manager).thisMonth.expenses, 450)
  })

  it('changes the payer when cash becomes UPI, and keeps every change', async () => {
    const entry = await saved('manager', { paymentMethod: 'CASH', spentBy: manager, amount: 300 })
    const at = `/expenses/${entry._id}`
    await ok('owner', 'PUT', at, { paymentMethod: 'UPI', transactionNumber: 'T-7' })
    let now = await read(entry._id)
    assert.equal(now.paidBy.name, 'Test Company')
    assert.deepEqual(now.history[0].changes.map((c) => [c.field, c.from, c.to]), [['paymentMethod', 'CASH', 'UPI'], ['transactionNumber', null, 'T-7'], ['paidBy', 'manager', 'Test Company']])
    assert.ok(now.history[0].byName && now.history[0].at)

    assert.equal((await call('owner', 'PUT', at, { paymentMethod: 'CASH' })).status, 400, 'back to cash needs a person')
    assert.equal((await read(entry._id)).paymentMethod, 'UPI', 'and nothing was changed')
    await ok('owner', 'PUT', at, { paymentMethod: 'CASH', spentBy: people[0].id })
    now = await read(entry._id)
    assert.deepEqual([now.payerKey, now.transactionNumber], [people[0].id, null])

    assert.equal((await call('owner', 'POST', `${at}/void`, { reason: ' ' })).status, 400)
    await ok('owner', 'POST', `${at}/void`, { reason: 'Entered twice' })
    now = await read(entry._id)
    assert.deepEqual([now.status, now.voidReason, now.history.length], ['VOIDED', 'Entered twice', 2])
    assert.equal((await call('owner', 'DELETE', at)).status, 404, 'nothing is erased')
  })

  it('keeps bills private, and marks "No bill" from ₹500, not for salaries', async () => {
    const [small, big, salary] = [await saved('manager', { amount: 499 }), await saved('manager', { amount: 500 }), await saved('manager', { amount: 9000, category: 'SALARY', salaryEmployee: people.find((p) => p.id.startsWith('employee:')).id.slice(9), salaryMonth: today().slice(0, 7) })]
    assert.deepEqual([small.noBill, big.noBill, salary.noBill], [false, true, false])
    const at = `/expenses/${big._id}/bills`
    assert.equal((await upload('plain', at, 'b.pdf', PDF, 'application/pdf')).status, 403)
    assert.equal((await upload('manager', at, 'b.pdf', Buffer.from('not really a pdf'), 'application/pdf')).status, 400)
    const added = await upload('manager', at, 'b.pdf', PDF, 'application/pdf')
    assert.equal(added.status, 201, added.message)
    await upload('manager', at, 'b.png', PNG, 'image/png')
    let now = await read(big._id)
    assert.deepEqual([now.noBill, now.bills.length], [false, 2])
    assert.ok(!JSON.stringify([added, now]).includes('fileId'), 'where the file is kept stays hidden')
    const [bill, second] = now.bills
    assert.deepEqual([await status('owner', `${at}/${bill._id}`), await status('plain', `${at}/${bill._id}`)], [200, 403])
    assert.equal((await fetch(`${base}/api${at}/${bill._id}`)).status, 401)
    assert.equal((await call('plain', 'DELETE', `${at}/${bill._id}`)).status, 403)
    for (const b of [bill, second]) await ok('manager', 'DELETE', `${at}/${b._id}`)
    now = await read(big._id)
    assert.deepEqual([now.noBill, now.bills.length, now.history.length], [true, 0, 4], 'every step is kept')
    assert.equal(await status('owner', `${at}/${bill._id}`), 404)
  })

  it('opens a total: type, who was paid, each payment, adding up to the total', async () => {
    await saved('manager', { category: 'GAS', amount: 900, paidTo: 'Sharma Stores' })
    await saved('manager', { category: 'GAS', amount: 100, paidTo: ' sharma   STORES ' })
    await saved('manager', { category: 'GAS', amount: 50 })
    await saved('manager', { category: 'OTHER', otherType: 'Pooja items', amount: 60 })
    await saved('manager', { category: 'OTHER', otherType: 'pooja  Items', amount: 40 })
    await saved('manager', { category: 'OTHER', otherType: 'Pest control', amount: 70, expenseDate: day(-1) })

    const adds = (tree, total) => {
      const sum = (rows, key = 'total') => rows.reduce((t, r) => t + r[key], 0)
      assert.equal(tree.total, total)
      assert.equal(sum(tree.types), total)
      for (const type of tree.types) {
        assert.equal(sum(type.people), type.total)
        for (const person of type.people) assert.equal(sum(person.payments, 'amount'), person.total)
      }
    }
    for (const query of [`from=${today()}&to=${today()}`, `from=${day(-1)}&to=${today()}`, `from=${day(-1)}&to=${today()}&category=GAS`, `from=${day(-1)}&to=${today()}&payer=${manager}`, `from=${day(-1)}&to=${today()}&payer=online&propertyId=${home}`]) {
      adds(await ok('manager', 'GET', `/expenses/breakdown?${query}`), (await ok('manager', 'GET', `/expenses/summary?${query}`)).total)
    }
    const month = today().slice(0, 7)
    adds(await ok('owner', 'GET', `/expenses/breakdown?month=${month}`), (await ok('owner', 'GET', `/dashboard/home?month=${month}`)).expenses.total)

    const { types } = await ok('manager', 'GET', `/expenses/breakdown?from=${day(-1)}&to=${today()}`)
    const gas = types.find((t) => t.category === 'GAS')
    assert.deepEqual(gas.people.map((p) => [p.name?.toLowerCase() || null, p.total, p.count]), [['sharma stores', 1000, 2], [null, 50, 1]])
    assert.deepEqual(types.filter((t) => t.category === 'OTHER').map((t) => [t.otherType.toLowerCase(), t.total]), [['pooja items', 100], ['pest control', 70]])
    assert.equal((await call('plain', 'GET', `/expenses/breakdown?month=${month}`)).status, 403)
  })

  it('filters by who paid', async () => {
    const { payers } = await ok('manager', 'GET', '/expenses/payers-used')
    assert.deepEqual(payers.map((p) => p.id), [manager, 'online'])
    const mine = (await ok('manager', 'GET', `/expenses?payer=${manager}`)).expenses
    assert.ok(mine.length && mine.every((e) => e.payerKey === manager))
    await M.Expense.collection.insertOne({ organization: org, property: home, category: 'WATER', amount: 20, paymentMethod: 'CASH', expenseDate: new Date(), status: 'ACTIVE', recordedBy: online.recordedBy, createdAt: new Date(), updatedAt: new Date() })
    const old = (await ok('manager', 'GET', '/expenses?payer=none')).expenses
    assert.deepEqual(old.map((e) => [e.category, e.payerKey]), [['WATER', 'none']])
    assert.equal((await call('manager', 'PUT', `/expenses/${old[0]._id}`, { amount: 25 })).status, 200, 'an old cash entry can be corrected without naming anyone')
    assert.equal((await call('manager', 'GET', '/expenses?payer=me')).status, 400)
  })
})
