// End-to-end HTTP tests: long lists, error codes, health and account deletion. All people are made up.
import { after, before, describe, it } from 'node:test'
import assert from 'node:assert/strict'

const given = process.env.E2E_MONGO_URI
const uri = given && (() => { const u = new URL(given); u.pathname = `${u.pathname}_phase1`; return u.toString() })()
const OWNER = { name: 'List Test Owner', phone: '9000000901', email: 'owner@livana-phase1-e2e.test', password: 'test-password-only' }

describe('Ready for more residents', { skip: !uri && 'set E2E_MONGO_URI to run' }, () => {
  let server, base, mongoose, M, org, home, other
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
  let token, n = 0
  const resident = async (name, { property = home, status = 'ACTIVE', extra = {} } = {}) => {
    n += 1
    const phone = String(9100000000 + n)
    const user = await M.User.create({ name, phone, email: `r${n}@livana-phase1-e2e.test`, passwordHash: 'x', role: 'TENANT', status: 'ACTIVE', organization: org })
    const tenant = await M.Tenant.create({ organization: org, property, user: user._id, name, phone, email: user.email, gender: 'MALE', moveInDate: new Date('2026-01-01'), status, ...extra })
    who[name] = token(user)
    return { user, tenant, phone }
  }

  before(async () => {
    assert.match(new URL(uri).pathname, /e2e/, 'The test database name must contain "e2e".')
    Object.assign(process.env, {
      JWT_SECRET: 'e2e-phase1-secret', MONGODB_URI: uri, FRONTEND_URL: 'http://localhost:5173',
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

    for (const [key, phone, permissions] of [['manager', '9000000902', ['VIEW_PAYMENTS']], ['plain', '9000000903', ['VIEW_TENANTS']]]) {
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

  it('reads rent and payments 50 at a time, with totals over everything', async () => {
    const a = await resident('Asha Test')
    const b = await resident('Binod Test')
    const c = await resident('Chetan Other', { property: other })
    const oid = () => new mongoose.Types.ObjectId()
    const dues = []
    const payments = []
    for (let i = 0; i < 120; i += 1) {
      const t = i < 60 ? a.tenant : i < 110 ? b.tenant : c.tenant
      const due = { _id: oid(), organization: org, property: t.property, tenant: t._id, allocation: oid(), rentPlan: oid(), billingMonth: `${2010 + Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, '0')}`, amount: 1000, paidAmount: i % 2 ? 400 : 0, status: i === 0 ? 'CANCELLED' : i % 2 ? 'PARTIAL' : 'PENDING', dueDate: new Date(Date.UTC(2020, 0, i + 1)), createdAt: new Date() }
      dues.push(due)
      payments.push({ _id: oid(), organization: org, property: t.property, tenant: t._id, rentDue: due._id, amount: 100, method: 'CASH', status: i % 3 ? 'VERIFIED' : 'PENDING', paymentDate: new Date(), createdAt: new Date(Date.UTC(2020, 0, i + 1)) })
    }
    await M.RentDue.collection.insertMany(dues)
    await M.Payment.collection.insertMany(payments)

    const seen = new Set()
    for (const [page, count, more] of [[1, 50, true], [2, 50, true], [3, 20, false]]) {
      const r = await ok('owner', 'GET', `/rent/dues/page?page=${page}`)
      assert.deepEqual([r.rows.length, r.total, r.more], [count, 120, more])
      assert.deepEqual(r.totals, { amount: 119000, paid: 24000, left: 95000 }, 'a cancelled bill is not counted')
      r.rows.forEach((row) => seen.add(row._id))
    }
    assert.equal(seen.size, 120)
    const paid = await ok('owner', 'GET', '/payments/page')
    assert.deepEqual([paid.rows.length, paid.total, paid.totals], [50, 120, { verified: 8000, pending: 4000, rejected: 0 }])

    const found = await ok('owner', 'GET', '/rent/dues/page?search=binod')
    assert.deepEqual([found.total, found.totals.amount], [50, 50000])
    assert.equal((await ok('owner', 'GET', `/payments/page?search=${a.phone}`)).total, 60)
    assert.equal((await ok('owner', 'GET', '/payments/page?search=(((')).total, 0)

    // The manager: only the property they look after, and only with the right.
    assert.equal((await ok('manager', 'GET', '/rent/dues/page')).total, 110)
    assert.equal((await ok('manager', 'GET', '/payments/page')).total, 110)
    assert.equal((await call('manager', 'GET', `/payments/page?propertyId=${other}`)).status, 403)
    for (const path of ['/rent/dues/page', '/rent/dues', '/payments/page', '/payments', `/rent/dues/${dues[0]._id}`]) assert.equal((await call('plain', 'GET', path)).status, 403, path)
    assert.equal((await call('manager', 'GET', `/rent/dues/${dues[115]._id}`)).status, 404)

    // A resident reads only their own bills, also when they ask for someone else's.
    const own = await ok('Asha Test', 'GET', `/rent/dues?tenantId=${b.tenant._id}`)
    const rows = own.dues || own.rentDues || own
    assert.equal(rows.length, 60)
    assert.ok(rows.every((d) => String(d.tenant._id) === String(a.tenant._id)))
    assert.equal((await call('Asha Test', 'GET', '/rent/dues/page')).status, 403)
  })

  it('gives a failure a code, keeps it clean, and shows it only to the owner', async () => {
    const original = M.ChangeLog.find
    M.ChangeLog.find = () => { throw new Error('No row for "Asha Test" with 9100000001 or asha@livana.test') }
    const failed = await call('owner', 'GET', '/change-log')
    M.ChangeLog.find = original
    assert.equal(failed.status, 500)
    assert.match(failed.message, /^Something went wrong\. Code [A-HJ-NP-Z2-9]{6}\.$/)
    const { problems } = await ok('owner', 'GET', '/change-log/problems')
    const saved = problems.find((p) => failed.message.includes(p.code))
    assert.equal(saved.role, 'BUSINESS_OWNER')
    assert.equal(saved.path, '/api/change-log')
    assert.doesNotMatch(saved.message, /Asha|91000|@/)
    const ttl = (await M.Problem.collection.indexes()).find((i) => i.expireAfterSeconds)
    assert.equal(ttl.expireAfterSeconds, 30 * 86400)
    assert.equal((await call('manager', 'GET', '/change-log/problems')).status, 403)
    assert.equal((await call('Asha Test', 'GET', '/change-log/problems')).status, 403)
  })

  it('does not sign anyone out when the database fails', async () => {
    const original = M.User.findById
    M.User.findById = () => { throw new Error('connection lost') }
    const failed = await call('owner', 'GET', '/auth/me')
    M.User.findById = original
    assert.equal(failed.status, 500)
    assert.equal((await call('owner', 'GET', '/auth/me')).status, 200)
    who.wrong = 'not-a-token'
    assert.equal((await call('wrong', 'GET', '/auth/me')).status, 401)
  })

  it('asks the database in the health check', async () => {
    assert.equal((await call(null, 'GET', '/health')).status, 200)
    const db = mongoose.connection.db
    const original = db.admin
    db.admin = () => ({ command: () => new Promise(() => {}), ping: () => new Promise(() => {}) })
    const command = db.command
    db.command = () => new Promise(() => {})
    const started = Date.now()
    const down = await call(null, 'GET', '/health')
    db.admin = original
    db.command = command
    assert.equal(down.status, 503)
    assert.ok(Date.now() - started < 7000)
  })

  it('deletes an account only after moving out, and only once', async () => {
    const paper = { kind: 'AADHAAR', storage: 'database', fileId: new mongoose.Types.ObjectId(), mimeType: 'image/png' }
    const { user, tenant, phone } = await resident('Deepak Leaving')
    await M.Tenant.collection.updateOne({ _id: tenant._id }, { $set: { 'kyc.documents': [paper], 'kyc.details.guardianPhone': '9100009999' } })
    await M.MessageLog.create({ organization: org, tenant: tenant._id, user: user._id, type: 'X', channel: 'SMS', to: phone, body: 'x', status: 'SENT' })

    // Ask, take back, ask again; never two at once.
    await ok('Deepak Leaving', 'POST', '/me/account-deletion', {})
    await ok('Deepak Leaving', 'DELETE', '/me/account-deletion')
    assert.equal((await call('Deepak Leaving', 'DELETE', '/me/account-deletion')).status, 409)
    const asks = await Promise.all([1, 2, 3].map(() => call('Deepak Leaving', 'POST', '/me/account-deletion', { note: 'Going home' })))
    assert.deepEqual(asks.map((r) => r.status).sort(), [201, 409, 409])
    const { requests } = await ok('owner', 'GET', '/account-deletions')
    const id = requests[0]._id
    assert.deepEqual([requests[0].status, requests[0].movedOut, requests[0].idPapers], ['WAITING', false, 1])

    assert.equal((await call('manager', 'GET', '/account-deletions')).status, 403)
    assert.equal((await call('Deepak Leaving', 'POST', `/account-deletions/${id}/approve`, {})).status, 403)
    assert.equal((await call('owner', 'POST', `/account-deletions/${id}/approve`, {})).status, 409, 'still living there')
    assert.equal((await M.AccountDeletion.findById(id)).status, 'WAITING')
    assert.equal((await call('owner', 'POST', `/account-deletions/${id}/decline`, { reason: ' ' })).status, 400)

    await M.Tenant.updateOne({ _id: tenant._id }, { $set: { status: 'LEFT' } })
    const answers = await Promise.all([
      call('owner', 'POST', `/account-deletions/${id}/approve`, {}),
      call('owner', 'POST', `/account-deletions/${id}/approve`, {}),
    ])
    assert.deepEqual(answers.map((r) => r.status).sort(), [200, 409])
    assert.equal((await call('Deepak Leaving', 'GET', '/auth/me')).status, 401)
    const gone = await M.User.findById(user._id).select('+passwordHash').lean()
    const kept = await M.Tenant.findById(tenant._id).lean()
    assert.ok(!JSON.stringify([gone, kept, await M.MessageLog.find({ tenant: tenant._id }).lean()]).includes(phone))
    assert.deepEqual([gone.email, gone.passwordHash, kept.email, kept.name, kept.kyc.documents.length, kept.kyc.details.guardianPhone], [undefined, undefined, null, 'Deepak Leaving', 1, null])
    // The number is free for someone new.
    await M.User.create({ name: 'New Person', phone, role: 'TENANT', status: 'ACTIVE', organization: org })
  })

  it('removes ID papers when ticked, and tells a resident who is declined', async () => {
    const left = await resident('Esha Left', { status: 'LEFT' })
    await M.Tenant.collection.updateOne({ _id: left.tenant._id }, { $set: { 'kyc.documents': [{ kind: 'AADHAAR', storage: 'database', fileId: new mongoose.Types.ObjectId() }], 'kyc.details.idLast4': '1234' } })
    await ok('Esha Left', 'POST', '/me/account-deletion', {})
    const id = String((await M.AccountDeletion.findOne({ user: left.user._id }))._id)
    await ok('owner', 'POST', `/account-deletions/${id}/decline`, { reason: 'Rent is still open' })
    assert.equal((await ok('Esha Left', 'GET', '/me/account-deletion')).request.reason, 'Rent is still open')
    assert.ok(await M.Notification.exists({ recipient: left.user._id, type: 'ACCOUNT_DELETION' }))
    await ok('Esha Left', 'POST', '/me/account-deletion', {})
    const second = String((await M.AccountDeletion.findOne({ user: left.user._id, status: 'WAITING' }))._id)
    await ok('owner', 'POST', `/account-deletions/${second}/approve`, { removeIdPapers: true })
    const t = await M.Tenant.findById(left.tenant._id).lean()
    assert.deepEqual([t.kyc.documents.length, t.kyc.details.idLast4], [0, null])
  })
})
