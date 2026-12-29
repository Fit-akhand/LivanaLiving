// End-to-end HTTP tests: complaints, reminders by hand, meals, the room list, and residents from a sheet. All people are made up.
import { after, before, describe, it } from 'node:test'
import assert from 'node:assert/strict'

const given = process.env.E2E_MONGO_URI
const uri = given && (() => { const u = new URL(given); u.pathname = `${u.pathname}_phase4`; return u.toString() })()
const OWNER = { name: 'List Test Owner', phone: '9000000901', email: 'owner@livana-phase4-e2e.test', password: 'test-password-only' }

describe('Complaints, reminders, meals, room list, import', { skip: !uri && 'set E2E_MONGO_URI to run' }, () => {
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
  // A resident who can sign in to the app.
  const resident = async (key, ...args) => {
    const id = await add(...args)
    const tenant = await M.Tenant.findById(id)
    const user = await M.User.create({ name: tenant.name, phone: tenant.phone, role: 'TENANT', status: 'ACTIVE', organization: org })
    await M.Tenant.updateOne({ _id: id }, { user: user._id })
    who[key] = token(user)
    return id
  }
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
  const dueOf = (tenant) => M.RentDue.findOne({ tenant }).sort({ billingMonth: 1 }).lean()

  before(async () => {
    assert.match(new URL(uri).pathname, /e2e/, 'The test database name must contain "e2e".')
    Object.assign(process.env, {
      JWT_SECRET: 'e2e-phase4-secret', MONGODB_URI: uri, FRONTEND_URL: 'http://localhost:5173',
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

    for (const [key, phone, permissions] of [['manager', '9000000902', ['VIEW_PAYMENTS', 'COLLECT_RENT', 'VIEW_TENANTS', 'EDIT_TENANTS', 'VIEW_COMPLAINTS', 'MANAGE_COMPLAINTS']], ['plain', '9000000903', ['VIEW_TENANTS']]]) {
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

  let asha, bina, complaint

  it('refuses another resident’s complaint, also by a changed address', async () => {
    asha = await resident('asha', 'Asha Test', { months: 1, agreed: 8000, received: 8000 })
    bina = await resident('bina', 'Bina Test', {})
    complaint = await ok('asha', 'POST', '/complaints', { title: 'Fan is not working', description: 'The fan stopped last night.', category: 'ELECTRICAL', priority: 'URGENT' })
    assert.equal((await ok('asha', 'GET', '/complaints')).complaints.length, 1)
    for (const path of ['/complaints', `/complaints?tenantId=${asha}`]) assert.equal((await ok('bina', 'GET', path)).complaints.length, 0, path)
    assert.equal((await ok('bina', 'GET', '/complaints/page?tab=ALL')).total, 0)
    const at = `/complaints/${complaint.complaint._id}`
    complaint = at
    assert.equal((await call('bina', 'GET', at)).status, 403)
    assert.equal((await call('bina', 'POST', `${at}/answer`, { fixed: true })).status, 403)
    assert.equal((await call('bina', 'PATCH', at, { title: 'Changed by hand' })).status, 403)
    assert.equal((await upload('bina', `${at}/messages`, 'a.png', PNG, 'image/png', { text: 'hello' })).status, 403)
    assert.equal((await call('plain', 'GET', at)).status, 403, 'a manager without the permission')
  })

  it('keeps messages, photos and steps, and lets the resident say if it is fixed', async () => {
    const at = complaint
    const read = async (as) => { return (await ok(as, 'GET', at)).complaint }
    assert.equal((await upload('asha', `${at}/messages`, 'a.png', PNG, 'image/png', { text: 'This one' })).status, 201)
    assert.equal((await upload('asha', `${at}/messages`, 'a.png', Buffer.from('not a photo'), 'image/png')).status, 400)
    const photo = (await read('asha')).history.find((e) => e.hasPhoto)
    assert.equal(photo.text, 'This one')
    assert.equal(await status('asha', `${at}/photos/${photo._id}`), 200)
    assert.equal(await status('bina', `${at}/photos/${photo._id}`), 403)

    // Urgent: 4 hours. Made to look 2 days older.
    await M.Complaint.updateOne({ _id: at.split('/')[2] }, { clockFrom: new Date(Date.now() - 52.5 * 3600000) })
    assert.equal((await read('manager')).late, '2 days')
    assert.equal((await ok('manager', 'GET', '/complaints/page?tab=LATE')).total, 1)

    assert.equal((await call('asha', 'POST', `${at}/answer`, { fixed: true })).status, 409, 'not resolved yet')
    await ok('manager', 'POST', `${at}/status`, { status: 'RESOLVED', resolutionNotes: 'New fan' })
    assert.deepEqual((await ok('manager', 'GET', '/complaints/page?tab=WAITING')).counts, { OPEN: 0, LATE: 0, WAITING: 1, ALL: 1 })
    await ok('asha', 'POST', `${at}/answer`, { fixed: false, note: 'Still stops' })
    let now = await read('asha')
    assert.deepEqual([now.status, now.reopened, now.late], ['OPEN', 1, null], 'opened again, with new time to fix')
    await ok('manager', 'POST', `${at}/status`, { status: 'RESOLVED' })
    await ok('asha', 'POST', `${at}/answer`, { fixed: true })
    now = await read('asha')
    assert.equal(now.status, 'CLOSED')
    assert.deepEqual(now.history.map((e) => e.kind), ['CREATED', 'MESSAGE', 'STATUS', 'FIXED_NO', 'STATUS', 'FIXED_YES'])
    assert.equal((await upload('asha', `${at}/messages`, 'a.png', PNG, 'image/png')).status, 409, 'closed')
  })

  it('takes a complaint from the team with or without a resident', async () => {
    const make = (extra) => call('manager', 'POST', '/complaints', { propertyId: String(home), title: 'Lift is stuck', description: 'Between two floors.', category: 'OTHER', ...extra })
    assert.equal((await make({})).status, 201)
    const forAsha = await make({ tenantId: asha })
    assert.equal(forAsha.status, 201, forAsha.message)
    const row = await M.Complaint.findOne({ tenant: asha }).sort({ createdAt: -1 })
    assert.ok(row.room && row.bed)
  })

  it('sends at most one reminder a day, by hand or automatic', async () => {
    await M.NotificationSettings.findOneAndUpdate({ organization: org }, { 'channels.sms': true }, { upsert: true })
    const list = await ok('manager', 'GET', `/rent/reminders?propertyId=${home}`)
    const row = list.residents.find((r) => r._id === asha)
    assert.equal(row.owed, 10000)
    assert.equal(row.bills, 2)
    assert.ok(row.daysLate > 0)
    assert.equal((await call('plain', 'GET', '/rent/reminders')).status, 403)

    const both = await Promise.all([1, 2].map(() => ok('manager', 'POST', '/rent/reminders', { tenantIds: [asha] })))
    assert.deepEqual(both.map((d) => d.results[0].result).sort(), ['ALREADY', 'SENT'])
    assert.equal((await ok('manager', 'POST', '/rent/reminders', { tenantIds: [asha] })).results[0].result, 'ALREADY')
    const sent = () => M.MessageLog.countDocuments({ tenant: asha, type: { $in: ['RENT_REMINDER', 'RENT_OVERDUE'] }, status: 'SENT' })
    const before = await sent()
    const { runDailyJobs } = await import('../src/jobs/dailyJobs.js')
    await runDailyJobs()
    assert.equal(await sent(), before, 'the daily job leaves them alone')
    assert.equal((await call('manager', 'POST', '/rent/reminders', { tenantIds: Array.from({ length: 26 }, () => asha) })).status, 400)
  })

  it('leaves out somebody whose payment waits to be verified', async () => {
    const id = await add('Waiting Person', { months: 1 })
    const due = await dueOf(id)
    await M.Payment.create({ organization: org, property: home, tenant: id, rentDue: due._id, amount: 100, method: 'CASH', paymentDate: new Date(), status: 'PENDING', recordedBy: (await M.User.findOne({ role: 'BUSINESS_OWNER' }))._id })
    assert.equal((await ok('manager', 'POST', '/rent/reminders', { tenantIds: [id] })).results[0].result, 'PAYMENT_WAITING')
  })

  it('stops starting reminders when the time is up', async () => {
    const { inBatches } = await import('../src/services/rentReminderService.js')
    let [now, most, done] = [0, 0, 0]
    const work = async () => { now += 1; most = Math.max(most, now); await new Promise((r) => setTimeout(r, 5)); now -= 1; done += 1 }
    assert.equal(await inBatches(Array(20).fill(1), work), 0)
    assert.deepEqual([most, done], [8, 20])
    assert.equal(await inBatches(Array(20).fill(1), work, { deadline: Date.now() - 1 }), 20)
  })

  it('shows only the messages that did not arrive', async () => {
    await M.MessageLog.create({ organization: org, channel: 'SMS', type: 'TEST', to: '9000000999', body: 'Test', status: 'SENT', delivery: 'UNDELIVERED' })
    const all = await ok('owner', 'GET', '/notification-settings/logs?notDelivered=true')
    const rows = all.logs || all
    assert.ok(rows.some((r) => r.delivery === 'UNDELIVERED'))
    assert.ok(rows.every((r) => r.status !== 'SENT' || r.delivery === 'UNDELIVERED'))
  })

  it('takes a meal off from tomorrow to a week ahead, never today', async () => {
    const put = (as, on, skip) => call(as, 'PUT', '/me/meals', { day: on, skip })
    for (const on of [today(), day(-1), day(8)]) assert.equal((await put('asha', on, ['DINNER'])).status, 400, on)
    const count = async () => {
      const d = await ok('manager', 'GET', `/food-menu/${home}/count`)
      return d.meals.find((m) => m.meal === 'DINNER')
    }
    const all = await count()
    assert.equal((await put('asha', day(1), ['DINNER'])).status, 200)
    const less = await count()
    assert.equal(less.eating, all.eating - 1)
    assert.deepEqual(less.notEating.map((p) => p.name), ['Asha Test'])

    // Not moved in yet, and gone by that day: neither is counted.
    await M.Allocation.updateOne({ tenant: bina }, { startDate: new Date(`${day(5)}T00:00:00+05:30`) })
    assert.equal((await count()).eating, less.eating - 1)
    await M.Allocation.updateOne({ tenant: bina }, { startDate: new Date(`${day(-5)}T00:00:00+05:30`) })
    await M.Tenant.updateOne({ _id: bina }, { status: 'NOTICE_PERIOD', expectedMoveOutDate: new Date(`${today()}T00:00:00+05:30`) })
    assert.equal((await count()).eating, less.eating - 1)
    await M.Tenant.updateOne({ _id: bina }, { status: 'ACTIVE', expectedMoveOutDate: null })
  })

  it('closes the room list once the resident agrees, and takes damage from the security', async () => {
    const item = (name, extra) => ({ name, count: 1, condition: 'GOOD', ...extra })
    const at = `/room-lists/${asha}`
    assert.equal((await call('plain', 'PUT', `${at}/in`, { items: [item('Bed')] })).status, 403)
    assert.equal((await call('manager', 'PUT', `${at}/out`, { items: [item('Bed')] })).status, 409, 'no notice given')

    let list = await ok('manager', 'PUT', `${at}/in`, { items: [item('Bed'), item('Fan', { charge: 500 })] })
    assert.equal(list.items[1].charge, 0, 'nothing is charged at move-in')
    assert.equal((await ok('asha', 'GET', '/me/room-lists')).lists.length, 0, 'not sent yet')
    list = await ok('manager', 'PUT', `${at}/in`, { items: list.items.map(({ _id, name, count, condition }) => ({ _id, name, count, condition })), revision: list.revision, send: true })
    const photo = await upload('manager', `${at}/in/items/${list.items[0]._id}/photo`, 'a.png', PNG, 'image/png')
    assert.equal(photo.status, 201, photo.message)
    const agree = (revision, body = { agree: true }) => call('asha', 'POST', '/me/room-lists/IN/answer', { ...body, revision })
    assert.equal((await agree(list.revision)).status, 409, 'it changed after they looked')
    const seen = (await ok('asha', 'GET', '/me/room-lists')).lists[0]
    assert.equal((await agree(seen.revision, { agree: false })).status, 400)
    assert.equal((await agree(seen.revision, { agree: false, note: 'The fan is noisy' })).status, 200)
    assert.equal((await agree(seen.revision)).status, 200)
    assert.equal((await agree(seen.revision, { agree: false, note: 'Changed my mind' })).status, 409)
    assert.equal((await call('manager', 'PUT', `${at}/in`, { items: [item('Bed')], revision: seen.revision })).status, 409)
    assert.equal((await upload('manager', `${at}/in/items/${list.items[0]._id}/photo`, 'a.png', PNG, 'image/png')).status, 409)
    assert.equal(await status('asha', `/me/room-lists/IN/items/${list.items[0]._id}/photo`), 200)

    await M.Tenant.updateOne({ _id: asha }, { status: 'NOTICE_PERIOD' })
    await ok('manager', 'PUT', `${at}/out`, { items: [item('Bed'), item('Fan', { condition: 'DAMAGED', charge: 700 }), item('Own lamp', { own: true, charge: 50 })], send: true })
    const preview = await ok('owner', 'GET', `/deposits/tenant/${asha}/preview`)
    assert.deepEqual(preview.roomCharges, [{ reason: 'Room: Fan damaged', amount: 700 }])
    const { deposit } = await ok('owner', 'POST', `/deposits/tenant/${asha}/settle`, { deductions: [{ reason: 'Lost key', amount: 100 }], refundMethod: 'CASH' })
    assert.deepEqual(deposit.settlement.deductions.map((d) => d.amount), [700, 100])
    assert.equal((await call('manager', 'PUT', `${at}/out`, { items: [item('Bed')], revision: 1 })).status, 409, 'settled')
  })

  it('finds a used bed and a bad date in the sheet, and never adds anybody twice', async () => {
    const { readSheet, writeSheet } = await import('../src/utils/sheetFile.js')
    const { COLUMNS, readDay, readMonth, readRupees } = await import('../src/services/importService.js')
    assert.deepEqual(['05/11/2026', '5-11-26', '31/02/2026', '11/25/2026', 'soon'].map(readDay), ['2026-11-05', '2026-11-05', null, null, null])
    assert.deepEqual(['11/2026', 'Nov 2026', '05/11/2026', '13/2026'].map(readMonth), ['2026-11', '2026-11', '2026-11', null])
    assert.deepEqual(['₹8,000', 8000, '8000.00', '8000.5', '-5'].map(readRupees), [8000, 8000, 8000, null, null])

    const template = await fetch(`${base}/api/import/${home}/template`, { headers: { cookie: `livana_token=${who.owner}` } })
    const page = readSheet(Buffer.from(await template.arrayBuffer())).rows
    assert.deepEqual(page[0].cells, COLUMNS.map(([, title]) => title))
    assert.equal(page.length - 1, await M.Bed.countDocuments({ property: home, status: 'AVAILABLE' }))
    assert.equal(await status('plain', `/import/${home}/template`), 403)

    const free = page.slice(1).map((r) => r.cells)
    const usedBed = await M.Bed.findOne({ property: home, status: 'OCCUPIED' }).lean()
    const usedRoom = await M.Room.findById(usedBed.room).lean()
    const first = `01/${today().slice(5, 7)}/${today().slice(0, 4)}`
    const row = (place, name, phone, shifted = first, more = []) => [place[0], place[1], name, phone, 'Male', shifted, '7000', '', '', ...more]
    const sheet = (rows) => writeSheet([{ name: 'Residents', widths: COLUMNS.map(() => 12), rows: [COLUMNS.map(([, t]) => t), ...rows] }])
    const check = (buffer, name = 'r.xlsx') => upload('owner', `/import/${home}/check`, name, buffer, 'application/octet-stream')
    const file = sheet([
      row(free[0], 'Good One', '9300000001', first, ['2000', '5000', '', 'Cash']),
      row([usedRoom.roomNumber, usedBed.bedNumber], 'Used Bed', '9300000002'),
      row(free[1], 'Bad Date', '9300000003', '31/02/2026'),
      row(free[0], 'Same Bed', '9300000004'),
      [free[2][0], free[2][1]],
    ])
    const before = await M.Tenant.countDocuments()
    const seen = (await check(file)).data
    assert.equal(await M.Tenant.countDocuments(), before, 'checking saves nothing')
    assert.equal(seen.rows.length, 4, 'an empty bed is not a mistake')
    assert.deepEqual(seen.rows.map((r) => r.errors.length), [0, 1, 1, 1])
    assert.match(seen.rows[1].errors[0], /already used/)
    assert.match(seen.rows[2].errors[0], /not a real date/)
    assert.match(seen.rows[3].errors[0], /same bed is in row 2/)

    const send = () => call('owner', 'POST', `/import/${home}`, { rows: seen.rows.map(({ line, cells }) => ({ line, cells })) })
    assert.deepEqual((await send()).data.results.map((r) => r.added), [true, false, false, false])
    const added = await M.Tenant.findOne({ phone: '9300000001' }).lean()
    assert.equal((await M.Deposit.findOne({ tenant: added._id })).agreedAmount, 5000)
    assert.ok((await send()).data.results.every((r) => !r.added))
    assert.equal(await M.Tenant.countDocuments(), before + 1)
    assert.equal((await check(file)).data.rows[0].already, true)

    const csv = Buffer.from(`\uFEFFRoom;Bed;Name;Mobile number;Gender;Shifted on;Rent\r\n${free[1][0]};${free[1][1]};"Comma; Person";9300000005;F;${first};6,500\r\n`)
    const read = (await check(csv, 'r.csv')).data
    assert.deepEqual([read.good, read.rows[0].cells.name], [1, 'Comma; Person'])
    for (const junk of [Buffer.from('PK\x03\x04 broken'), Buffer.from('hello'), Buffer.from('')]) assert.equal((await check(junk)).status, 400)
    assert.equal((await upload('plain', `/import/${home}/check`, 'r.xlsx', file, 'application/octet-stream')).status, 403)
  })
})
