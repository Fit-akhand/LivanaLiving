// End-to-end HTTP tests: the accountant's sign-in, checks, cash counts and questions. All people are made up.
import { after, before, describe, it } from 'node:test'
import assert from 'node:assert/strict'

const given = process.env.E2E_MONGO_URI
const uri = given && (() => { const u = new URL(given); u.pathname = `${u.pathname}_phase8`; return u.toString() })()
const OWNER = { name: 'List Test Owner', phone: '9000000501', email: 'owner@livana-phase8-e2e.test', password: 'test-password-only' }

describe('Accountant', { skip: !uri && 'set E2E_MONGO_URI to run' }, () => {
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
      JWT_SECRET: 'e2e-phase8-secret', ACCOUNTS_FROM: '2026-01-01', MONGODB_URI: uri, FRONTEND_URL: 'http://localhost:5173',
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
    for (const [key, phone, permissions] of [['manager', '9000000502', all], ['buyer', '9000000503', ['ADD_EXPENSES', 'VIEW_EXPENSES']]]) {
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

  const spend = async (as, amount, extra = {}) => (await ok(as, 'POST', '/expenses', { propertyId: home, category: 'GROCERY', amount, paymentMethod: 'CASH', spentBy: `user:${manager}`, expenseDate: today(), ...extra })).expense
  const list = (query = '', as = 'accountant') => ok(as, 'GET', `/accounts/expenses?month=${today().slice(0, 7)}${query}`)
  const row = async (id) => (await list('&filter=all')).rows.find((r) => r._id === String(id))
  const check = (rows, as = 'accountant') => call(as, 'POST', '/accounts/expenses/check', { items: rows.map((r) => ({ id: r._id, mark: r.mark })) })
  const signIn = async (phone, password) => {
    const response = await fetch(`${base}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ identifier: phone, password }) })
    const cookie = (response.headers.getSetCookie?.() || []).find((c) => c.startsWith('livana_token='))
    return { status: response.status, token: cookie?.split(';')[0].split('=')[1] }
  }

  it('lets the owner add an accountant, whose private link works once', async () => {
    const body = { name: 'Asha Books', phone: '9000000550', propertyIds: [home] }
    assert.equal((await call('manager', 'POST', '/accountants', body)).status, 403)
    assert.equal((await call('owner', 'POST', '/accountants', { ...body, phone: '9000000502' })).status, 409, 'a number that is taken')
    const first = await ok('owner', 'POST', '/accountants', body)
    accountant = first.accountant._id
    const path = (l) => `/accountants/link/${l.split('/').pop()}`
    link = (await ok('owner', 'POST', `/accountants/${accountant}/link`)).invitationLink
    assert.equal((await call('nobody', 'GET', path(first.invitationLink))).status, 410, 'a new link ends the old one')
    assert.equal((await call('nobody', 'GET', path(link))).data.name, 'Asha Books')
    const tries = await Promise.all([1, 2].map(() => call('nobody', 'POST', path(link), { password: 'made-up-pass-1' })))
    assert.deepEqual(tries.map((t) => t.status).sort(), [200, 410])
    assert.equal((await call('nobody', 'POST', path(link), { password: 'made-up-pass-2' })).status, 410)
    const signed = await signIn('9000000550', 'made-up-pass-1')
    assert.equal(signed.status, 200)
    who.accountant = signed.token
    assert.equal((await call('owner', 'DELETE', `/accountants/${accountant}`)).status, 409, 'someone who joined is not removed')

    const unused = await ok('owner', 'POST', '/accountants', { name: 'Never Came', phone: '9000000551', propertyIds: [home] })
    await M.Accountant.updateOne({ _id: unused.accountant._id }, { linkExpiresAt: new Date(Date.now() - 1000) })
    assert.equal((await call('nobody', 'POST', path(unused.invitationLink), { password: 'made-up-pass-1' })).status, 410, 'three days have passed')
    await ok('owner', 'DELETE', `/accountants/${unused.accountant._id}`)
  })

  it('keeps every other address closed to the accountant', async () => {
    const { readFileSync } = await import('node:fs')
    const { accountantRefused } = await import('../src/utils/accountantRules.js')
    const source = readFileSync(new URL('../src/app.js', import.meta.url), 'utf8')
    const mounts = [...new Set([...source.matchAll(/app\.use\(\s*'(\/api\/[^']+)'/g)].map((m) => m[1]))]
    assert.ok(mounts.length > 40)
    const open = ['/api/accounts', '/api/account-questions', '/api/notifications']
    for (const mount of mounts) assert.equal(accountantRefused(`${mount}/`), !open.includes(mount), mount)
    for (const mount of mounts.filter((m) => !open.includes(m) && !['/api/public', '/api/health', '/api/csp-reports'].includes(m))) {
      for (const path of ['', `/${home}`, '/summary']) {
        const { status } = await call('accountant', 'GET', `${mount.slice(4)}${path}`)
        assert.ok([401, 403, 404].includes(status), `${mount}${path} answered ${status}`)
      }
    }
    for (const path of ['/expenses', '/payments', '/rent/dues', '/tenants', '/documents', '/dashboard/home', '/cash', `/end-of-day/${home}`, '/accountants', '/auth/organization', '/notification-settings', '/reports/summary']) {
      assert.equal((await call('accountant', 'GET', path)).status, 403, path)
    }
    const expense = await spend('manager', 111)
    assert.equal((await call('accountant', 'PUT', `/expenses/${expense._id}`, { amount: 1 })).status, 403)
    assert.equal((await call('accountant', 'POST', `/expenses/${expense._id}/void`, { reason: 'No' })).status, 403)
    for (const path of ['/auth/me', '/notifications', '/accounts/setup', '/accounts/home', '/account-questions']) assert.equal((await call('accountant', 'GET', path)).status, 200, path)
    for (const as of ['manager', 'buyer', 'nobody']) assert.ok([401, 403].includes((await call(as, 'GET', '/accounts/home')).status), as)
  })

  it('shows only the accountant’s own properties', async () => {
    const far = await spend('owner', 333, { propertyId: other, spentBy: `user:${(await M.User.findOne({ role: 'BUSINESS_OWNER' }))._id}` })
    assert.equal(await row(far._id), undefined)
    assert.equal((await call('accountant', 'GET', `/accounts/expenses?propertyId=${other}`)).status, 403)
    assert.equal((await check([{ _id: far._id, mark: 'x' }])).status, 404)
    assert.equal((await call('accountant', 'POST', '/account-questions', { about: 'EXPENSE', expenseId: far._id, text: 'What is it?' })).status, 404)
    assert.deepEqual((await ok('accountant', 'GET', '/accounts/setup')).properties.map((p) => p._id), [String(home)])
  })

  it('checks entries, and the check falls away when the money changes', async () => {
    const [a, b] = [await spend('manager', 600), await spend('manager', 600)]
    let seen = [await row(a._id), await row(b._id)]
    assert.deepEqual(seen[0].flags, ['TWICE', 'NO_BILL'])
    assert.equal((await check(seen, 'owner')).status, 403, 'the owner only looks')
    assert.equal((await check(seen)).data.checked, 2)
    assert.equal((await list('&filter=checked')).total, 2)

    // Something that is not money leaves the check; an amount does not.
    await ok('manager', 'PUT', `/expenses/${a._id}`, { description: 'Rice', paidTo: 'Demo Stores' })
    assert.equal((await row(a._id)).state, 'CHECKED')
    for (const change of [{ amount: 650 }, { category: 'MILK' }, { expenseDate: day(-1) }, { paymentMethod: 'UPI', spentBy: null }]) {
      await ok('manager', 'PUT', `/expenses/${a._id}`, change)
      const now = await row(a._id)
      if (!now) break // yesterday was last month
      assert.equal(now.state, 'CHANGED', JSON.stringify(change))
      assert.ok(now.flags.includes('CHANGED'))
      assert.equal((await check([now])).data.checked, 1)
    }
    const online = await row(a._id)
    if (online) {
      assert.ok(online.flags.includes('NO_NUMBER') && online.flags.includes('NO_PAYER'))
      await ok('manager', 'PUT', `/expenses/${a._id}`, { transactionNumber: 'T8123456' })
      assert.equal((await row(a._id)).state, 'CHECKED', 'a number added later does not undo it')
    }
    // Cancelled after the check: still shown, as changed.
    await ok('manager', 'POST', `/expenses/${b._id}/void`, { reason: 'Entered twice' })
    assert.deepEqual([(await row(b._id)).state, (await row(b._id)).status], ['CHANGED', 'VOIDED'])

    const c = await spend('manager', 90)
    const stale = await row(c._id)
    await ok('manager', 'PUT', `/expenses/${c._id}`, { amount: 95 })
    assert.equal((await check([stale])).status, 409, 'it changed while the accountant looked')
    await check([await row(c._id)])
    await ok('accountant', 'POST', `/accounts/expenses/${c._id}/uncheck`)
    assert.equal((await row(c._id)).state, 'LEFT')
    assert.ok(!JSON.stringify(await ok('manager', 'GET', `/expenses/${c._id}`)).includes('"check"'))
  })

  it('does not check entries from before the start date', async () => {
    const early = await spend('manager', 70)
    process.env.ACCOUNTS_FROM = day(1)
    assert.equal((await row(early._id)).checkable, false)
    assert.equal((await check([await row(early._id)])).status, 409)
    process.env.ACCOUNTS_FROM = ''
    assert.equal((await check([await row(early._id)])).status, 409, 'nothing is checked without a date')
    process.env.ACCOUNTS_FROM = '2026-01-01'
    assert.equal((await check([await row(early._id)])).status, 200)
  })

  it('writes down counted cash without changing the cash book', async () => {
    await ok('owner', 'PUT', `/cash/start/${manager}`, { day: today(), amount: 50000 })
    const [m] = (await ok('accountant', 'GET', '/accounts/cash')).managers.filter((x) => x._id === manager)
    assert.deepEqual([m.started, m.due], [true, true])
    const count = (body, as = 'accountant') => call(as, 'POST', `/accounts/cash/${manager}/count`, body)
    assert.equal((await count({ counted: 1, seen: m.expected }, 'owner')).status, 403)
    assert.equal((await count({ counted: 1, seen: m.expected - 1 })).status, 409)
    assert.equal((await count({ counted: m.expected - 40, seen: m.expected, note: 'Two notes missing' })).data.count.difference, -40)
    for (const recipient of [manager, (await M.User.findOne({ role: 'BUSINESS_OWNER' }))._id]) assert.ok(await M.Notification.exists({ recipient, title: 'Cash count does not match' }))
    assert.equal((await ok('manager', 'GET', '/cash/book')).inHand, m.expected)
    const after = (await ok('accountant', 'GET', '/accounts/cash')).managers.find((x) => x._id === manager)
    assert.deepEqual([after.due, after.counts[0].difference], [false, -40])
    assert.ok(!('entries' in after))
  })

  it('asks, gets an answer and settles', async () => {
    const expense = await spend('buyer', 260)
    const ask = (body) => ok('accountant', 'POST', '/account-questions', body)
    const { question } = await ask({ about: 'EXPENSE', expenseId: expense._id, person: true, text: 'What was this for?' })
    assert.equal(question.toName, 'buyer')
    assert.equal((await list('&filter=question')).total, 1)
    assert.equal((await ok('accountant', 'GET', '/accounts/home')).questions, 1)
    assert.equal((await ok('manager', 'GET', '/account-questions')).questions.length, 0, 'not asked to them')
    assert.equal((await call('manager', 'POST', `/account-questions/${question._id}/messages`, { text: 'Not mine' })).status, 404)
    assert.equal((await ok('buyer', 'POST', `/account-questions/${question._id}/messages`, { text: 'Onions' })).question.status, 'ANSWERED')
    assert.equal((await call('buyer', 'POST', `/account-questions/${question._id}/settle`)).status, 403)
    assert.equal((await ok('accountant', 'POST', `/account-questions/${question._id}/messages`, { text: 'How many kilos?' })).question.status, 'WAITING')
    assert.equal((await ok('accountant', 'POST', `/account-questions/${question._id}/settle`)).question.status, 'SETTLED')
    assert.equal((await call('buyer', 'POST', `/account-questions/${question._id}/messages`, { text: 'Two' })).status, 409)
    assert.equal((await ask({ about: 'EXPENSE', expenseId: expense._id, text: 'Owner, is it fine?' })).question.toName !== 'buyer', true)
    assert.equal((await ask({ about: 'CASH', managerId: manager, person: true, text: 'Where is the rest?' })).question.toName, 'manager')
    assert.equal((await ok('owner', 'GET', '/account-questions')).questions.length, 3)
  })

  it('a changed property list and a switched-off sign-in work at once', async () => {
    await ok('owner', 'PUT', `/accountants/${accountant}/properties`, { propertyIds: [other] })
    assert.deepEqual((await ok('accountant', 'GET', '/accounts/setup')).properties.map((p) => p._id), [String(other)])
    assert.ok(!(await ok('accountant', 'GET', '/account-questions')).questions.some((q) => q.about === 'EXPENSE'))
    await ok('owner', 'PATCH', `/accountants/${accountant}/status`, { on: false })
    assert.equal((await call('accountant', 'GET', '/accounts/setup')).status, 401)
    assert.equal((await signIn('9000000550', 'made-up-pass-1')).status, 403)
    assert.equal((await call('owner', 'POST', `/accountants/${accountant}/link`)).status, 409)
    await ok('owner', 'PATCH', `/accountants/${accountant}/status`, { on: true })
    assert.equal((await signIn('9000000550', 'made-up-pass-1')).status, 200)
  })
})
