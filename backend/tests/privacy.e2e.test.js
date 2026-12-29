// Opens every address of the app with other people's records, as a resident, a manager of another property, an
// accountant of another property and signed out. The names of those people must never come back.
import { readFileSync } from 'node:fs'
import { after, before, describe, it } from 'node:test'
import assert from 'node:assert/strict'

const given = process.env.E2E_MONGO_URI
const uri = given && (() => { const u = new URL(given); u.pathname = `${u.pathname}_private`; return u.toString() })()
const OWNER = { name: 'Month Test Owner', phone: '9000000101', email: 'owner@livana-private-e2e.test', password: 'test-password-only' }

const today = () => new Date(Date.now() + 5.5 * 3600000).toISOString().slice(0, 10)
const monthBack = (n) => { const [y, m] = today().split('-').map(Number); return new Date(Date.UTC(y, m - 1 - n, 1)).toISOString().slice(0, 7) }
const lastOf = (month) => new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5)), 0)).toISOString().slice(0, 10)

describe('Other people’s data', { skip: !uri && 'set E2E_MONGO_URI to run' }, () => {
  let server, base, mongoose, M, org, home, other, token, manager, ownerId, routes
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
      JWT_SECRET: 'e2e-private-secret', ACCOUNTS_FROM: `${LAST}-01`, MONGODB_URI: uri, FRONTEND_URL: 'http://localhost:5173',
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
    const user = await M.User.create({ name: 'Manager', phone: '9000000102', role: 'PROPERTY_MANAGER', status: 'ACTIVE', organization: org })
    const { PERMISSIONS } = await import('../src/constants/permissions.js')
    await M.PropertyManagerAssignment.create({ manager: user._id, property: home, assignedBy: owner._id, status: 'ACTIVE', permissions: Object.values(PERMISSIONS) })
    who.manager = token(user)
    manager = String(user._id)
    for (const [key, phone] of [['accountant', '9000000103'], ['second', '9000000104']]) {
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


  // Every route with its full address, read from the code, so that new ones are looked at too.
  const allRoutes = () => {
    const read = (path) => readFileSync(new URL(`../src/${path}`, import.meta.url), 'utf8')
    const app = read('app.js')
    const files = new Map()
    for (const [, one, many, from] of app.matchAll(/import (?:(\w+)|\{([^}]+)\}) from '\.\/([^']*[rR]outes\.js)'/g)) for (const name of (one || many).split(',')) files.set(name.trim(), [from, one ? 'router' : name.trim()])
    const found = []
    for (const [, mount, name] of app.matchAll(/app\.use\(\s*'\/api([^']*)',\s*(\w+)\s*\)/g)) {
      if (!files.has(name)) continue
      const [from, variable] = files.get(name)
      for (const [, on, method, path] of read(from).matchAll(/(\w+)\.(get|post|put|patch|delete)\(\s*'([^']+)'/g)) if (on === variable || (variable === 'router' && /router/i.test(on))) found.push({ method: method.toUpperCase(), path: `${mount}${path === '/' ? '' : path}` })
    }
    return found
  }
  const FAR = 'Farhidden' // of the other property
  const NEAR = 'Nextdoor' // another resident of the same property
  const ids = { far: [], near: [] }

  const fill = async (property, name, phone) => {
    const user = await M.User.create({ name: `${name} Person`, phone, email: `${name.toLowerCase()}@livana-private-e2e.test`, role: 'TENANT', status: 'ACTIVE', organization: org })
    const freeBed = async () => M.Bed.findOne({ property, status: 'AVAILABLE', _id: { $nin: await M.Booking.distinct('bed') } })
    const bed = await freeBed()
    const { tenantId } = await ok('owner', 'POST', '/allocations/existing', { bedId: String(bed._id), name: `${name} Resident`, phone: `9100000${phone.slice(-3)}`, gender: 'MALE', moveInDate: `${LAST}-10`, monthlyRent: 5000, makeAgreement: false, security: { amount: 5000, receivedOn: `${LAST}-10`, method: 'CASH' }, rent: { mode: 'UNPAID', fromMonth: LAST } })
    await M.Tenant.updateOne({ _id: tenantId }, { user: user._id })
    who[name] = token(user)
    const due = await M.RentDue.findOne({ tenant: tenantId })
    const paid = await ok('owner', 'POST', '/payments', { rentDueId: String(due._id), amount: 100, method: 'UPI', transactionReference: `${name}612345`, paymentDate: today(), verify: true })
    const expense = (await ok('owner', 'POST', '/expenses', { propertyId: property, category: 'GROCERY', amount: 10, paymentMethod: 'UPI', expenseDate: today(), paidTo: `${name} Shop`, description: `${name} note` })).expense
    await ok('owner', 'POST', '/advances', { tenantId, amount: 9000, method: 'CASH', note: `${name} advance` })
    const complaint = await M.Complaint.create({ organization: org, property, tenant: tenantId, createdBy: user._id, title: `${name} complaint`, description: `${name} complaint text`, category: 'OTHER' })
    const free = await freeBed()
    const booking = await ok('owner', 'POST', '/bookings', { propertyId: property, name: `${name} Guest`, phone: `9100001${phone.slice(-3)}`, gender: 'MALE', bedId: String(free._id), roomId: String(free.room), expectedMoveInDate: today(), monthlyRent: 5000, depositAmount: 4000, amount: 1500 })
    const staff = await ok('owner', 'POST', '/employees', { propertyId: property, name: `${name} Cook`, designation: 'Cook', salary: 1000, joinDate: '2026-01-01' })
    const [deposit, advance, allocation, plan] = await Promise.all(['Deposit', 'Advance', 'Allocation', 'RentPlan'].map((m) => M[m].findOne({ tenant: tenantId }).select('_id')))
    const note = await M.Notification.create({ organization: org, recipient: user._id, type: 'GENERAL', title: `${name} notice`, message: `${name} words` })
    return [tenantId, user._id, due._id, paid.payment?._id || paid._id, expense._id, complaint._id, booking._id, (staff.employee || staff)._id, deposit?._id, advance?._id, allocation?._id, plan?._id, note._id, bed._id, bed.room].filter(Boolean).map(String)
  }
  const sweep = async (as, wanted, addresses) => {
    const seen = []
    for (const address of addresses) {
      const response = await raw(as, 'GET', address)
      const text = await response.text()
      for (const name of wanted) if (text.includes(name)) seen.push(`${as} GET ${address} (${response.status}) shows ${name}`)
    }
    return seen
  }
  const filled = (path, id) => path.replace(/:(\w+)/g, (_, key) => (/month/i.test(key) ? LAST : id))

  it('never shows them, on any address', { timeout: 180000 }, async () => {
    ids.far = await fill(other, FAR, '9000000110')
    ids.near = await fill(home, NEAR, '9000000111')
    await fill(home, 'Myself', '9000000112')
    routes = allRoutes()
    assert.ok(routes.length > 250, `${routes.length} routes found`)
    // Left out: the bare transaction numbers that bank matching needs, because one bank account may serve several
    // properties. They come without names, amounts or properties, and only to those who verify payments.
    const reads = [...new Set(routes.filter((r) => r.method === 'GET' && !r.path.startsWith('/jobs') && r.path !== '/payments/recorded-references').map((r) => r.path))]
    const addresses = (list, property) => reads.flatMap((path) => (path.includes(':')
      ? [...list, property].map((id) => filled(path, id))
      : ['', `?propertyId=${property}`, `?tenantId=${list[0]}`, `?q=a&search=a&month=${LAST}`].map((q) => path + q)))
    const [far, near] = [addresses(ids.far, other), addresses(ids.near, home)]

    const owner = await sweep('owner', [FAR], far)
    assert.ok(new Set(owner.map((s) => s.split(' ')[2].split('?')[0])).size > 25, 'the owner does see them, so the test looks in the right places')
    assert.deepEqual(await sweep('manager', [FAR], far), [])
    assert.deepEqual(await sweep('accountant', [FAR], far), [])
    assert.deepEqual(await sweep('Myself', [FAR], far), [])
    assert.deepEqual(await sweep('Myself', [NEAR], near), [])
    assert.deepEqual(await sweep('nobody', [FAR, NEAR], [...far, ...near]), [])
  })

  it('never lets them be changed or removed', { timeout: 180000 }, async () => {
    const writes = routes.filter((r) => r.method !== 'GET' && r.path.includes(':') && !r.path.startsWith('/public') && !/^\/auth|activate|\/link\//.test(r.path))
    assert.ok(writes.length > 80)
    const done = []
    for (const [as, list] of [['manager', ids.far], ['accountant', ids.far], ['Myself', [...ids.far, ...ids.near]], ['nobody', ids.near]]) {
      for (const { method, path } of writes) for (const id of list) {
        const { status } = await call(as, method, filled(path, id), method === 'DELETE' ? undefined : {})
        if (status < 400 || status >= 500) done.push(`${as} ${method} ${filled(path, id)} -> ${status}`)
      }
    }
    assert.deepEqual(done, [])
  })
})
