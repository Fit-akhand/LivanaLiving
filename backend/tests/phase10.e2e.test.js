// End-to-end HTTP tests: the admin's switch (on, view only, paused), who may reach it, and other people's data. All people are made up.
import { after, before, describe, it } from 'node:test'
import assert from 'node:assert/strict'

const given = process.env.E2E_MONGO_URI
const uri = given && (() => { const u = new URL(given); u.pathname = `${u.pathname}_phase10`; return u.toString() })()
const OWNER = { name: 'List Test Owner', phone: '9000000301', email: 'owner@livana-phase10-e2e.test', password: 'test-password-only' }

describe('Admin control', { skip: !uri && 'set E2E_MONGO_URI to run' }, () => {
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
  let token, manager, buyer, other, link, accountant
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
      JWT_SECRET: 'e2e-phase10-secret', ACCOUNTS_FROM: '2026-01-01', CRON_SECRET: 'e2e-cron', RAZORPAY_KEY_ID: 'made-up', RAZORPAY_KEY_SECRET: 'made-up', RAZORPAY_WEBHOOK_SECRET: 'made-up', MONGODB_URI: uri, FRONTEND_URL: 'http://localhost:5173',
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
    ;[home, other] = (await M.Property.find().sort({ name: 1 })).map((p) => p._id)

    const all = ['VIEW_EXPENSES', 'ADD_EXPENSES', 'EDIT_EXPENSES', 'REMOVE_EXPENSES', 'VIEW_PAYMENTS', 'COLLECT_RENT', 'VERIFY_PAYMENTS', 'VIEW_TENANTS', 'EDIT_TENANTS', 'VIEW_BOOKINGS', 'MANAGE_BOOKINGS']
    for (const [key, phone, permissions] of [['manager', '9000000302', all], ['buyer', '9000000303', ['ADD_EXPENSES', 'VIEW_EXPENSES']]]) {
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

  const ADMIN = { name: 'Zed Admin', email: 'admin@livana-phase10-e2e.test', phone: '9000000310', password: 'made-up-admin-1' }
  const signIn = async (phone, password) => {
    const response = await fetch(`${base}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ identifier: phone, password }) })
    const cookie = (response.headers.getSetCookie?.() || []).find((c) => c.startsWith('livana_token='))
    return { status: response.status, token: cookie?.split(';')[0].split('=')[1] }
  }
  const set = (what, to, reason = 'Agreed in writing') => ok('admin', 'POST', '/admin/control', { what, to, reason })
  const expense = (amount = 50) => ({ propertyId: home, category: 'GROCERY', amount, paymentMethod: 'CASH', spentBy: `user:${manager}`, expenseDate: today() })
  let resident

  it('makes one admin, whom the owner can neither see nor change', async () => {
    const { savePlatformAdmin } = await import('../src/setup/platformAdmin.js')
    await assert.rejects(savePlatformAdmin({ ...ADMIN, password: 'short' }), /10 characters/)
    await assert.rejects(savePlatformAdmin({ ...ADMIN, phone: OWNER.phone }), /mobile number/)
    assert.equal((await savePlatformAdmin(ADMIN)).created, true)
    await assert.rejects(savePlatformAdmin({ ...ADMIN, email: 'second@livana-phase10-e2e.test', phone: '9000000311' }), /already an admin/)
    who.admin = (await signIn(ADMIN.phone, ADMIN.password)).token
    assert.equal((await savePlatformAdmin(ADMIN)).created, false)
    assert.equal((await call('admin', 'GET', '/admin/control')).status, 401, 'a new password ends the old sign-in')
    who.admin = (await signIn(ADMIN.phone, ADMIN.password)).token

    const user = await M.User.create({ name: 'Resident One', phone: '9000000320', role: 'TENANT', status: 'ACTIVE', organization: org })
    resident = await M.Tenant.create({ organization: org, property: home, user: user._id, name: user.name, phone: user.phone, email: 'one@livana-phase10-e2e.test', gender: 'MALE', moveInDate: new Date('2026-01-01'), status: 'ACTIVE' })
    who.resident = token(user)
    const books = await M.User.create({ name: 'Books', phone: '9000000321', role: 'ACCOUNTANT', status: 'ACTIVE', organization: org })
    await M.Accountant.create({ organization: org, user: books._id, name: 'Books', phone: books.phone, properties: [home], addedBy: books._id })
    who.accountant = token(books)

    for (const as of ['owner', 'manager', 'buyer', 'resident', 'accountant']) {
      assert.ok([403, 404].includes((await call(as, 'GET', '/admin/control')).status), as)
      assert.ok([403, 404].includes((await call(as, 'POST', '/admin/control', { what: 'mode', to: 'PAUSED', reason: 'No' })).status), as)
    }
    assert.equal((await call('owner', 'GET', '/admin/control')).message, 'Resource not found.')
    assert.equal((await call('nobody', 'GET', '/admin/control')).status, 401)
    for (const path of ['/managers', '/staff', '/employees', '/accountants', '/change-log', '/support/access', '/auth/organization', `/expenses/payers?propertyId=${home}`]) {
      const text = JSON.stringify(await call('owner', 'GET', path))
      assert.ok(!text.includes('Zed Admin') && !text.includes(ADMIN.phone) && !text.includes(ADMIN.email), path)
    }
    for (const path of ['/tenants', '/payments', '/expenses', '/dashboard/home', '/properties', '/auth/organization', '/accounts/home']) assert.equal((await call('admin', 'GET', path)).status, 403, path)
  })

  it('needs a reason to limit something, and keeps the history', async () => {
    assert.equal((await call('admin', 'POST', '/admin/control', { what: 'mode', to: 'PAUSED' })).status, 400)
    assert.equal((await call('admin', 'POST', '/admin/control', { what: 'bookings', to: 'PAUSED', reason: 'x' })).status, 400)
    assert.equal((await call('admin', 'GET', '/admin/control')).data.mode, 'ON')
    await Promise.all([set('mode', 'VIEW', 'Agreed 1'), set('mode', 'VIEW', 'Agreed 1')])
    await set('mode', 'ON', undefined)
    const { history } = await ok('admin', 'GET', '/admin/control')
    assert.deepEqual(history.map((h) => [h.what, h.from, h.to, h.reason, h.byName]), [['mode', 'VIEW', 'ON', 'Agreed in writing', 'Zed Admin'], ['mode', 'ON', 'VIEW', 'Agreed 1', 'Zed Admin']], 'two clicks at once are one change')
  })

  it('lets everyone look and nobody change on view only', async () => {
    await set('mode', 'VIEW')
    const { spent } = { spent: await M.Expense.countDocuments() }
    for (const [as, path] of [['owner', '/expenses'], ['manager', '/tenants'], ['resident', '/me/stay'], ['accountant', '/accounts/home']]) assert.ok((await call(as, 'GET', path)).status !== 503, path)
    for (const [as, method, path, body] of [
      ['owner', 'POST', '/expenses', expense()], ['manager', 'PUT', `/expenses/${home}`, {}], ['resident', 'POST', '/complaints', {}], ['accountant', 'POST', '/account-questions', {}],
      ['owner', 'PATCH', '/auth/me', { name: 'New Name' }], ['nobody', 'POST', '/public/stays/a/b/reserve', {}], ['nobody', 'POST', '/auth/forgot-password', { email: OWNER.email }], ['owner', 'DELETE', `/bookings/${home}`],
    ]) {
      const result = await call(as, method, path, body)
      assert.deepEqual([result.status, result.state], [503, 'VIEW'], `${method} ${path}`)
    }
    assert.equal(await M.Expense.countDocuments(), spent)
    assert.equal((await ok('nobody', 'GET', '/app-status')).mode, 'VIEW')
  })

  it('changes nothing in the database by only looking, on view only', async () => {
    const { readFileSync } = await import('node:fs')
    const mounts = [...new Set([...readFileSync(new URL('../src/app.js', import.meta.url), 'utf8').matchAll(/app\.use\(\s*'\/api(\/[^']+)'/g)].map((m) => m[1]))].filter((m) => !['/jobs', '/admin'].includes(m))
    const hash = async () => (await mongoose.connection.db.command({ dbHash: 1 })).collections
    const before = await hash()
    const more = ['/rent/dues', '/rent/summary', '/dashboard/home', '/dashboard/summary', '/bookings', '/reports/summary', '/me/stay', '/me/dues', '/auth/me', '/auth/organization', `/end-of-day/${home}`, `/properties/${home}`, `/tenants/${resident._id}`, `/advances?tenantId=${resident._id}`, '/cash/book', '/accounts/setup', `/accounts/months/${home}/${today().slice(0, 7)}`]
    for (const as of ['owner', 'manager', 'resident', 'accountant']) for (const path of [...mounts, ...more]) assert.notEqual((await call(as, 'GET', path)).status, 500, `${as} ${path}`)
    const now = await hash()
    const touched = Object.keys(now).filter((name) => now[name] !== before[name])
    assert.deepEqual(touched, [])
  })

  it('lets nobody in while paused, except the admin, and skips the daily run', async () => {
    await set('mode', 'PAUSED')
    for (const as of ['owner', 'manager', 'resident', 'accountant', 'nobody']) for (const path of ['/properties', '/public/stays/a/b', '/notifications', '/receipts/x', '/AUTH/demo', '//expenses', '/%65xpenses']) {
      const result = await call(as, 'GET', path)
      assert.deepEqual([result.status, result.message], [503, 'The service is paused.'], `${as} ${path}`)
    }
    assert.equal((await call('owner', 'POST', '/expenses', expense())).status, 503)
    assert.equal((await call('owner', 'GET', '/auth/me')).status, 200)
    assert.equal((await signIn(OWNER.phone, OWNER.password)).status, 200)
    assert.equal((await call('nobody', 'GET', '/health')).status, 200)
    assert.equal((await call('nobody', 'POST', '/gateway/webhook', {})).status, 401, 'the payment company still gets through to the signature check')
    const daily = await fetch(`${base}/api/jobs/daily`, { headers: { authorization: 'Bearer e2e-cron' } })
    assert.deepEqual((await daily.json()).data.summary, { skipped: 'PAUSED' })
    who.admin = (await signIn(ADMIN.phone, ADMIN.password)).token
    assert.equal((await set('mode', 'ON', undefined)).mode, 'ON')
    assert.equal((await call('owner', 'POST', '/expenses', expense())).status, 201, 'one click and it runs again')
  })

  it('switches off new bookings and online payments by themselves', async () => {
    await set('bookings', false)
    await set('onlinePayments', false)
    for (const [as, path] of [['owner', '/bookings'], ['nobody', '/public/stays/a/b/reserve'], ['nobody', '/public/stays/a/b/reserve/check'], ['resident', '/gateway/orders']]) assert.deepEqual([(await call(as, 'POST', path, {})).status, (await call(as, 'POST', path, {})).state], [503, 'OFF'], path)
    assert.equal((await ok('resident', 'GET', '/gateway/config')).enabled, false)
    assert.equal((await call('owner', 'POST', '/expenses', expense(60))).status, 201)
    await set('bookings', true)
    await set('onlinePayments', true)
    assert.equal((await ok('resident', 'GET', '/gateway/config')).enabled, true)
    assert.equal((await call('owner', 'POST', '/bookings', {})).status, 400, 'open again: only the form is empty')
  })
})
