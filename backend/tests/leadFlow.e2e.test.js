// The whole path over HTTP: lead -> visit -> booking -> move-in -> ID -> agreement -> money.
// Needs a throwaway MongoDB replica set (payment verification uses a transaction). The database is emptied.
//   E2E_MONGO_URI="mongodb://127.0.0.1:27099/livana_e2e?directConnection=true" npm test
import { after, before, describe, it } from 'node:test'
import assert from 'node:assert/strict'

const uri = process.env.E2E_MONGO_URI
const SIGNATURE = `data:image/png;base64,${'A'.repeat(2400)}`
// A 1x1 PNG, enough for the upload checks.
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64')

describe('lead to move-in', { skip: !uri && 'set E2E_MONGO_URI to run' }, () => {
  let server, base, mongoose, today
  const who = {}
  const ids = {}

  const call = async (as, method, path, body) => {
    const form = body instanceof FormData
    const response = await fetch(`${base}/api${path}`, {
      method,
      headers: { cookie: `livana_token=${who[as]}`, ...(body && !form ? { 'content-type': 'application/json' } : {}) },
      body: body ? (form ? body : JSON.stringify(body)) : undefined,
    })
    return { status: response.status, ...(await response.json().catch(() => ({}))) }
  }
  const ok = async (...args) => {
    const result = await call(...args)
    assert.ok(result.status < 300, `${args[1]} ${args[2]} -> ${result.status} ${result.message} ${JSON.stringify(result.errors || '')}`)
    return result.data
  }

  before(async () => {
    assert.match(new URL(uri).pathname, /e2e/, 'The test database name must contain "e2e".')
    // Never reach a real provider from a test.
    Object.assign(process.env, {
      JWT_SECRET: 'e2e-secret', MONGODB_URI: uri, WHATSAPP_PROVIDER: 'console', SMS_PROVIDER: 'console', EMAIL_PROVIDER: 'console',
      CLOUDINARY_CLOUD_NAME: '', CLOUDINARY_API_KEY: '', CLOUDINARY_API_SECRET: '',
    })
    const { default: app } = await import('../src/app.js')
    mongoose = (await import('mongoose')).default
    await mongoose.connect(uri)
    await mongoose.connection.dropDatabase()
    await Promise.all(Object.values(mongoose.models).map((model) => model.init()))

    const load = async (name) => (await import(`../src/models/${name}.js`)).default
    const [User, Organization, Property, Room, Bed, ManagerAssignment, StaffAssignment] = await Promise.all(
      ['User', 'Organization', 'Property', 'Room', 'Bed', 'PropertyManagerAssignment', 'StaffAssignment'].map(load)
    )
    const { MANAGER_ALLOWED_PERMISSIONS } = await import('../src/constants/managerPermissions.js')
    const { STAFF_ALLOWED_PERMISSIONS } = await import('../src/constants/staffPermissions.js')
    const { generateAccessToken } = await import('../src/utils/token.js')
    today = (await import('../src/utils/passRules.js')).todayInIndia()

    const person = (name, role, n) => User.create({ name, role, phone: `900000000${n}`, email: `${role.toLowerCase()}${n}@livana-e2e.test`, status: 'ACTIVE' })
    const owner = await person('Owner One', 'BUSINESS_OWNER', 1)
    const org = await Organization.create({ name: 'E2E Stays', owner: owner._id })
    const manager = await person('Meena Manager', 'PROPERTY_MANAGER', 2)
    const staff = await person('Sunil Staff', 'STAFF', 3)
    const viewer = await person('Vik Viewer', 'STAFF', 4)
    await User.updateMany({}, { organization: org._id })
    const property = await Property.create({ organization: org._id, name: 'E2E House', type: 'PG', address: '1 Test Road', city: 'Gurugram', state: 'Haryana', pincode: '122001' })
    const room = await Room.create({ organization: org._id, property: property._id, roomNumber: '101', floor: 1, type: 'TRIPLE', capacity: 3 })
    const beds = await Bed.create(['A', 'B', 'C'].map((bedNumber) => ({ organization: org._id, property: property._id, room: room._id, bedNumber })))
    await ManagerAssignment.create({ manager: manager._id, property: property._id, assignedBy: owner._id, permissions: MANAGER_ALLOWED_PERMISSIONS })
    await StaffAssignment.create({ staff: staff._id, property: property._id, assignedBy: owner._id, designation: 'Caretaker', permissions: STAFF_ALLOWED_PERMISSIONS })
    await StaffAssignment.create({ staff: viewer._id, property: property._id, assignedBy: owner._id, designation: 'Trainee', permissions: ['VIEW_BOOKINGS', 'VIEW_TENANTS'] })

    Object.assign(ids, { property: String(property._id), room: String(room._id), beds: beds.map((b) => String(b._id)) })
    for (const [key, user] of Object.entries({ owner, manager, staff, viewer })) {
      who[key] = generateAccessToken(await User.findById(user._id))
    }
    server = app.listen(0)
    await new Promise((resolve) => server.once('listening', resolve))
    base = `http://127.0.0.1:${server.address().port}`
  })

  after(async () => {
    server?.close()
    await mongoose?.disconnect()
  })

  it('lets staff pick from their own properties only', async () => {
    const mine = await ok('staff', 'GET', '/properties')
    assert.deepEqual((mine.properties || mine).map((p) => p.name), ['E2E House'])
    assert.equal((await call('staff', 'GET', `/properties/${ids.property}`)).status, 403)
  })

  it('records a lead and the room they were shown', async () => {
    const lead = await ok('staff', 'POST', '/enquiries', { propertyId: ids.property, name: 'Asha Rao', phone: '9000045670', gender: 'FEMALE', source: 'WALK_IN' })
    ids.lead = lead._id
    const seen = await ok('staff', 'POST', `/enquiries/${ids.lead}/visits`, { on: today, roomId: ids.room, bedId: ids.beds[0], outcome: 'LIKED', note: 'Wants the window bed' })
    assert.equal(seen.status, 'VISITED')
    assert.equal(seen.visits[0].roomNumber, '101')
    assert.equal(seen.visits[0].byName, 'Sunil Staff')
    const byHand = await call('staff', 'PATCH', `/enquiries/${ids.lead}`, { status: 'BOOKED' })
    assert.equal(byHand.status, 400)
  })

  it('books the bed with a token and holds it', async () => {
    const body = { propertyId: ids.property, enquiryId: ids.lead, name: 'Asha Rao', phone: '9000045670', gender: 'FEMALE', roomId: ids.room, bedId: ids.beds[0], expectedMoveInDate: today, monthlyRent: 8000, depositAmount: 10000, amount: 3000, receipt: { amount: 1000, method: 'UPI', reference: 'UTR1' } }
    assert.equal((await call('viewer', 'POST', '/bookings', body)).status, 403)
    const booking = await ok('staff', 'POST', '/bookings', body)
    ids.booking = booking._id
    assert.equal(booking.status, 'CONFIRMED')
    assert.equal(booking.paymentStatus, 'PARTIAL')
    assert.equal(booking.person.name, 'Asha Rao')

    assert.equal((await ok('manager', 'GET', `/bookings/${ids.booking}`)).tokenPaid, 1000)
    const rooms = await ok('staff', 'GET', `/bookings/beds?propertyId=${ids.property}`)
    assert.equal(rooms[0].beds[0].state, 'HELD')
    assert.equal((await ok('staff', 'GET', `/enquiries/${ids.lead}`)).status, 'BOOKED')

    const second = await call('staff', 'POST', '/bookings', { ...body, enquiryId: undefined, name: 'Other Person', phone: '9000045671', receipt: undefined })
    assert.equal(second.status, 409)
    assert.equal((await call('staff', 'POST', `/bookings/${ids.booking}/receipts`, { amount: 5000, method: 'CASH' })).status, 400)
    const topped = await ok('staff', 'POST', `/bookings/${ids.booking}/receipts`, { amount: 2000, method: 'CASH' })
    assert.equal(topped.paymentStatus, 'PAID')
  })

  const LICENCE = { fatherName: 'Ramesh Kumar', motherName: 'Sunita Devi', permanentAddress: '12 Lake Road, Jaipur', idType: 'AADHAAR', idNumber: '123412341234' }
  const licence = (bookingId) => ok('staff', 'PUT', `/bookings/${bookingId}/details`, LICENCE)

  it('will not move anyone in until the licence details are complete', async () => {
    const early = await call('staff', 'POST', `/bookings/${ids.booking}/move-in`, { bedId: ids.beds[0], moveInDate: today, monthlyRent: 8000, dueDay: 5, firstMonthRent: 8000, depositAmount: 10000 })
    assert.equal(early.status, 400)
    for (const text of ['Father', 'Mother', 'Permanent address', 'ID type']) assert.match(early.message, new RegExp(text))
    await ok('staff', 'PUT', `/bookings/${ids.booking}/details`, { ...LICENCE, motherName: 'S.' })
    const half = await call('staff', 'POST', `/bookings/${ids.booking}/move-in`, { bedId: ids.beds[0], moveInDate: today, monthlyRent: 8000, dueDay: 5, firstMonthRent: 8000, depositAmount: 10000 })
    assert.match(half.message, /Mother.*first and last name/)
    await licence(ids.booking)
  })

  const moveIn = (over = {}) => ({
    bedId: ids.beds[0], moveInDate: today, monthlyRent: 8000, dueDay: 5, firstMonthRent: 8000, depositAmount: 10000,
    tokenAppliesTo: 'DEPOSIT', depositNow: { amount: 5000, method: 'CASH' }, rentNow: { amount: 8000, method: 'UPI', reference: 'UTR2' }, ...over,
  })

  it('adds new residents only through a booking, unless the owner does it', async () => {
    const person = { propertyId: ids.property, name: 'Walk In', phone: '9000045699', gender: 'MALE', moveInDate: today }
    assert.equal((await call('staff', 'POST', '/tenants', person)).status, 403)
    assert.equal((await call('manager', 'POST', '/tenants', person)).status, 403)
    const added = await ok('owner', 'POST', '/tenants', person)
    const tenantId = added._id || added.tenant?._id
    const staffTry = await call('staff', 'POST', '/allocations', { tenantId, bedId: ids.beds[2], startDate: today })
    assert.equal(staffTry.status, 403, staffTry.message)
    // The held bed stays held, even for the owner.
    const held = await call('owner', 'POST', '/allocations', { tenantId, bedId: ids.beds[0], startDate: today })
    assert.equal(held.status, 409, held.message)
  })

  it('shows who can complete a move-in, and lets a booking be changed', async () => {
    assert.equal((await ok('staff', 'GET', `/bookings/${ids.booking}`)).can.moveIn, true)
    const limited = (await ok('viewer', 'GET', `/bookings/${ids.booking}`)).can
    assert.equal(limited.moveIn, false)
    assert.ok(limited.missing.includes('Create allocations'))
    assert.equal((await ok('staff', 'GET', '/bookings/access'))[ids.property].verify, false)

    const moved = await ok('staff', 'PATCH', `/bookings/${ids.booking}`, { bedId: ids.beds[1], monthlyRent: 8500 })
    assert.equal(moved.bed.bedNumber, 'B')
    assert.equal(moved.monthlyRent, 8500)
    await ok('staff', 'PATCH', `/bookings/${ids.booking}`, { bedId: ids.beds[0], monthlyRent: 8000 })
  })

  it('changes nothing when the move-in is refused', async () => {
    assert.equal((await call('viewer', 'POST', `/bookings/${ids.booking}/move-in`, moveIn())).status, 403)
    const tooMuch = await call('staff', 'POST', `/bookings/${ids.booking}/move-in`, moveIn({ depositNow: { amount: 9000, method: 'CASH' } }))
    assert.equal(tooMuch.status, 400)
    assert.equal(await mongoose.models.Tenant.countDocuments({ phone: '9000045670' }), 0)
    assert.equal((await mongoose.models.Bed.findById(ids.beds[0])).status, 'AVAILABLE')
  })

  it('moves in once, even when tapped twice', async () => {
    const both = await Promise.all([1, 2].map(() => call('staff', 'POST', `/bookings/${ids.booking}/move-in`, moveIn())))
    assert.deepEqual(both.map((r) => r.status).sort(), [201, 409], both.map((r) => r.message).join(' | '))
    const done = both.find((r) => r.status === 201).data
    ids.tenant = done.tenantId
    assert.equal(done.depositPending, 2000)
    assert.equal(done.paymentsAwaitingVerification, 1)

    assert.equal(await mongoose.models.Tenant.countDocuments({ phone: '9000045670' }), 1)
    assert.equal(await mongoose.models.Allocation.countDocuments({ tenant: ids.tenant, status: 'ACTIVE' }), 1)
    assert.equal((await mongoose.models.Bed.findById(ids.beds[0])).status, 'OCCUPIED')
    assert.equal((await mongoose.models.Deposit.findOne({ tenant: ids.tenant })).amount, 8000)
    assert.equal((await ok('staff', 'GET', `/enquiries/${ids.lead}`)).status, 'CONVERTED')
    assert.equal((await ok('staff', 'GET', `/bookings/${ids.booking}`)).status, 'COMPLETED')
  })

  it('collects the rest of the deposit and verifies the rent', async () => {
    assert.equal((await call('staff', 'POST', `/onboarding/${ids.tenant}/deposit-payments`, { amount: 2500, method: 'CASH' })).status, 400)
    await ok('staff', 'POST', `/onboarding/${ids.tenant}/deposit-payments`, { amount: 2000, method: 'CASH' })

    const before = await ok('staff', 'GET', `/onboarding/${ids.tenant}`)
    assert.equal(before.movedInBy, 'Sunil Staff')
    assert.equal(before.can.verify, false)
    const payment = before.money.payments[0]
    assert.equal(String(payment.rentDue), String(before.money.dues[0]._id), 'a waiting payment shows against its month')
    assert.equal(before.steps.find((s) => s.key === 'FIRST_RENT').waiting, true)
    assert.equal((await call('staff', 'POST', `/payments/${payment._id}/verify`)).status, 403)
    await ok('manager', 'POST', `/payments/${payment._id}/verify`)

    const after = await ok('manager', 'GET', `/onboarding/${ids.tenant}`)
    const done = Object.fromEntries(after.steps.map((s) => [s.key, s.done]))
    assert.deepEqual([done.BED, done.DEPOSIT, done.RENT_PLAN, done.FIRST_RENT, done.ID, done.AGREEMENT], [true, true, true, true, false, false])
    assert.ok(after.money.payments[0].receiptNumber)
  })

  it('takes ID on site and signs the agreement in person', async () => {
    const preview = await ok('staff', 'POST', `/tenants/${ids.tenant}/agreement/preview`, {})
    assert.equal(preview.terms.deposit, 10000)
    await mongoose.models.Tenant.updateOne({ _id: ids.tenant }, { 'kyc.details.motherName': null })
    const incomplete = await call('staff', 'POST', `/tenants/${ids.tenant}/agreement`, { terms: preview.terms })
    assert.equal(incomplete.status, 400)
    assert.match(incomplete.message, /not complete.*Mother/)
    await mongoose.models.Tenant.updateOne({ _id: ids.tenant }, { 'kyc.details.motherName': 'Sunita Devi' })
    const agreement = await ok('staff', 'POST', `/tenants/${ids.tenant}/agreement`, { terms: preview.terms })

    const sign = { signature: SIGNATURE, name: 'Asha Rao', consent: true }
    assert.equal((await call('staff', 'POST', `/documents/${agreement._id}/sign-in-person`, sign)).status, 400, 'needs photo and ID first')
    for (const kind of ['PHOTO', 'ID_FRONT']) {
      const form = new FormData()
      form.set('kind', kind)
      form.set('file', new Blob([PNG], { type: 'image/png' }), `${kind}.png`)
      await ok('staff', 'POST', `/tenants/${ids.tenant}/kyc/documents`, form)
    }
    const signed = await ok('staff', 'POST', `/documents/${agreement._id}/sign-in-person`, sign)
    assert.equal(signed.status, 'TENANT_SIGNED')
    assert.equal(signed.signatures[0].verifiedBy, 'IN_PERSON')
    assert.equal(signed.signatures[0].witnessName, 'Sunil Staff')

    assert.equal((await call('staff', 'POST', `/documents/${agreement._id}/countersign`, { ...sign, name: 'Sunil Staff' })).status, 403)
    assert.equal((await ok('manager', 'POST', `/documents/${agreement._id}/countersign`, { ...sign, name: 'Meena Manager' })).status, 'COMPLETED')

    const end = await ok('owner', 'GET', `/onboarding/${ids.tenant}`)
    assert.equal(end.steps.find((s) => s.key === 'AGREEMENT').done, true)
  })

  it('releases the bed when a booking is cancelled, keeping the money record', async () => {
    const booking = await ok('manager', 'POST', '/bookings', { propertyId: ids.property, name: 'Ravi Kumar', phone: '9000045672', bedId: ids.beds[1], expectedMoveInDate: today, amount: 1000, receipt: { amount: 1000, method: 'CASH' } })
    assert.equal((await call('manager', 'POST', `/bookings/${booking._id}/receipts`, { amount: 1, method: 'CASH' })).status, 400)
    assert.equal((await call('manager', 'PATCH', `/bookings/${booking._id}/cancel`, { refundAmount: 2000, refundMethod: 'CASH' })).status, 400)
    const cancelled = await ok('manager', 'PATCH', `/bookings/${booking._id}/cancel`, { reason: 'Plan changed', refundAmount: 500, refundMethod: 'CASH' })
    assert.equal(cancelled.refund.amount, 500)
    assert.equal((await call('manager', 'DELETE', `/bookings/${booking._id}`)).status, 409)
    const rooms = await ok('manager', 'GET', `/bookings/beds?propertyId=${ids.property}`)
    assert.equal(rooms[0].beds[1].state, 'FREE')
  })

  it('gives a walk-in booking a lead, and a manager can move them in', async () => {
    const booking = await ok('manager', 'POST', '/bookings', { propertyId: ids.property, name: 'Neha Walk', phone: '9000045673', gender: 'FEMALE', bedId: ids.beds[1], expectedMoveInDate: today, source: 'PHONE' })
    const lead = await ok('manager', 'GET', `/enquiries/${booking.enquiry}`)
    assert.deepEqual([lead.status, lead.source, lead.name], ['BOOKED', 'PHONE', 'Neha Walk'])
    await licence(booking._id)
    const done = await ok('manager', 'POST', `/bookings/${booking._id}/move-in`, {
      bedId: ids.beds[1], moveInDate: today, monthlyRent: 7000, dueDay: 5, firstMonthRent: 7000, depositAmount: 0,
      rentNow: { amount: 7000, method: 'CASH' }, markVerified: true,
    })
    assert.equal(done.paymentsAwaitingVerification, 0)
    assert.equal((await ok('manager', 'GET', `/enquiries/${booking.enquiry}`)).status, 'CONVERTED')

    const { items } = await ok('manager', 'GET', '/onboarding')
    const mine = items.find((i) => i.tenant._id === done.tenantId)
    assert.deepEqual(mine.missing.map((m) => m.key), ['ID', 'DETAILS', 'AGREEMENT'], 'no deposit was agreed')
    assert.equal(items.some((i) => i.tenant._id === ids.tenant && i.missing.some((m) => m.key === 'AGREEMENT')), false)
    ids.walkIn = done.tenantId
  })

  it('lets a manager move a resident to another bed', async () => {
    const current = await mongoose.models.Allocation.findOne({ tenant: ids.walkIn, status: 'ACTIVE' })
    await ok('manager', 'POST', `/allocations/${current._id}/end`, { endDate: today })
    await ok('manager', 'POST', '/allocations', { tenantId: ids.walkIn, bedId: ids.beds[2], startDate: today })
  })

  it('uses an open lead for the same number instead of making a second one', async () => {
    const lead = await ok('staff', 'POST', '/enquiries', { propertyId: ids.property, name: 'Karan Lead', phone: '9000045674' })
    const booking = await ok('staff', 'POST', '/bookings', { propertyId: ids.property, name: 'Karan Lead', phone: '9000045674', expectedMoveInDate: today })
    assert.equal(String(booking.enquiry), lead._id)
    await ok('staff', 'PATCH', `/bookings/${booking._id}/cancel`, {})
    assert.equal(await mongoose.models.Enquiry.countDocuments({ phone: '+919000045674' }), 1)
  })

  it('asks why a lead is not joining', async () => {
    const lead = await ok('staff', 'POST', '/enquiries', { propertyId: ids.property, name: 'Tara No', phone: '9000045675' })
    assert.equal((await call('staff', 'PATCH', `/enquiries/${lead._id}`, { status: 'LOST' })).status, 400)
    const closed = await ok('staff', 'PATCH', `/enquiries/${lead._id}`, { status: 'LOST', lostReason: 'Rent too high' })
    assert.equal(closed.lostReason, 'Rent too high')
    assert.equal((await ok('staff', 'PATCH', `/enquiries/${lead._id}`, { status: 'CONTACTED' })).lostReason, null)
  })

  it('shows this month’s income, expenses and today’s spending', async () => {
    const before = await ok('owner', 'GET', '/dashboard/overview')
    const monthStart = `${today.slice(0, 7)}-01`
    const lastMonth = new Date(Date.parse(`${monthStart}T00:00:00Z`) - 10 * 864e5).toISOString().slice(0, 10)

    // An older month's rent, paid in that month: it must not count as this month's income.
    const plan = await mongoose.models.RentPlan.findOne({ tenant: ids.tenant, status: 'ACTIVE' })
    const old = await mongoose.models.RentDue.create({
      organization: plan.organization, property: plan.property, tenant: plan.tenant, allocation: plan.allocation, rentPlan: plan._id,
      billingMonth: lastMonth.slice(0, 7), dueDate: new Date(lastMonth), amount: 6000,
    })
    const record = async (amount, paymentDate) => {
      const created = await ok('staff', 'POST', '/payments', { rentDueId: String(old._id), amount, method: 'CASH', paymentDate })
      return (created.payment || created)._id
    }
    const earlier = await record(2000, lastMonth)
    const now = await record(1500, today)
    const pending = await ok('owner', 'GET', '/dashboard/overview')
    assert.equal(pending.payments.thisMonth.amount, before.payments.thisMonth.amount, 'unverified money is not income')
    assert.equal(pending.rent.outstanding, before.rent.outstanding + 6000)

    await ok('manager', 'POST', `/payments/${earlier}/verify`)
    await ok('manager', 'POST', `/payments/${now}/verify`)
    const paid = await ok('owner', 'GET', '/dashboard/overview')
    assert.equal(paid.payments.thisMonth.amount, before.payments.thisMonth.amount + 1500)
    assert.equal(paid.rent.outstanding, before.rent.outstanding + 6000 - 3500)

    const spentBy = (await ok('staff', 'GET', `/expenses/payers?propertyId=${ids.property}`)).people[0].id
    const spend = (amount, expenseDate) => ok('staff', 'POST', '/expenses', { propertyId: ids.property, category: 'FOOD', amount, paymentMethod: 'CASH', spentBy, expenseDate })
    await spend(500, today)
    await spend(300, monthStart)
    await spend(1000, lastMonth)
    const spent = await ok('owner', 'GET', '/dashboard/overview')
    const todayAlso = monthStart === today ? 300 : 0
    assert.equal(spent.expenses.total, 800)
    assert.equal(spent.expenses.today, 500 + todayAlso)

    const summary = await ok('staff', 'GET', `/expenses/summary?propertyId=${ids.property}`)
    assert.equal(summary.total, 800)
    assert.equal(summary.today.total, 500 + todayAlso)
    assert.equal(summary.days[0].date, today)
    assert.equal(summary.days.reduce((sum, day) => sum + day.total, 0), 800)
    const previous = await ok('manager', 'GET', `/expenses/summary?month=${lastMonth.slice(0, 7)}`)
    assert.equal(previous.total, 1000)
    assert.equal(previous.today.total, 500 + todayAlso, 'today stays today whatever month is open')
    assert.equal((await call('viewer', 'GET', '/expenses/summary')).status, 403)
  })

  it('keeps a manager’s expense list to the property picked', async () => {
    const other = await mongoose.models.Property.create({ organization: (await mongoose.models.Property.findById(ids.property)).organization, name: 'Not Mine', type: 'PG', address: 'a', city: 'c', state: 's', pincode: '122001' })
    for (const who_ of ['manager', 'staff']) {
      assert.equal((await call(who_, 'GET', `/expenses?propertyId=${other._id}`)).status, 403)
      assert.equal((await call(who_, 'GET', `/expenses/summary?propertyId=${other._id}`)).status, 403)
    }
  })

  it('shows the funnel', async () => {
    const { funnel } = await ok('owner', 'GET', '/enquiries?status=ALL')
    // Asha, Ravi (cancelled), Neha, Karan (cancelled) and Tara. Walk-ins are counted too.
    assert.deepEqual(funnel, { total: 5, visited: 1, booked: 2, movedIn: 2 })
  })

  it('offers a bed that empties later only from that date, and lists maintenance beds', async () => {
    const property = await mongoose.models.Property.findById(ids.property)
    const spare = await mongoose.models.Bed.create({ organization: property.organization, property: property._id, room: ids.room, bedNumber: 'D', status: 'MAINTENANCE' })
    ids.spare = String(spare._id)
    const leaveOn = new Date(Date.parse(`${today}T00:00:00Z`) + 6 * 864e5).toISOString().slice(0, 10)
    await mongoose.models.Tenant.updateOne({ _id: ids.walkIn }, { status: 'NOTICE_PERIOD', expectedMoveOutDate: new Date(leaveOn) })
    const bedOn = async (day, number) => (await ok('staff', 'GET', `/bookings/beds?propertyId=${ids.property}&moveInDate=${day}`))[0].beds.find((b) => b.bedNumber === number)
    assert.deepEqual([(await bedOn(today, 'C')).state, (await bedOn(today, 'C')).leavesOn], ['LATER', leaveOn])
    assert.equal((await bedOn(leaveOn, 'C')).state, 'FREES_ON')
    assert.equal((await bedOn(today, 'D')).state, 'MAINTENANCE')

    const body = { propertyId: ids.property, name: 'Later Booker', phone: '9000045680', bedId: ids.beds[2] }
    const early = await call('staff', 'POST', '/bookings', { ...body, expectedMoveInDate: today })
    assert.equal(early.status, 409)
    assert.match(early.message, /vacant on/)
    const booked = await ok('staff', 'POST', '/bookings', { ...body, expectedMoveInDate: leaveOn })
    assert.equal(booked.bed.bedNumber, 'C')
    assert.equal((await call('staff', 'POST', '/bookings', { ...body, name: 'Repair Booker', phone: '9000045681', bedId: ids.spare, expectedMoveInDate: today })).status, 409)
  })

  it('takes the token off the first month’s rent and refuses more than rent plus deposit', async () => {
    await mongoose.models.Bed.updateOne({ _id: ids.spare }, { status: 'AVAILABLE' })
    const body = { propertyId: ids.property, name: 'Token Person', phone: '9000045682', gender: 'MALE', bedId: ids.spare, expectedMoveInDate: today, monthlyRent: 8000, depositAmount: 5000 }
    assert.equal((await call('staff', 'POST', '/bookings', { ...body, receipt: { amount: 14000, method: 'CASH' } })).status, 400)
    const booking = await ok('staff', 'POST', '/bookings', { ...body, receipt: { amount: 3000, method: 'UPI', reference: '433100000001' } })
    assert.deepEqual([booking.tokenPaid, booking.paymentStatus, booking.status], [3000, 'PAID', 'CONFIRMED'])
    await mongoose.models.PaymentSettings.create({ organization: booking.organization, property: ids.property, upiId: 'test@upi', accountName: 'E2E Stays' })
    assert.equal((await ok('staff', 'GET', `/bookings/upi?propertyId=${ids.property}`)).upiId, 'test@upi')
    assert.equal((await call('viewer', 'GET', `/bookings/upi?propertyId=${ids.property}`)).status, 403)

    await licence(booking._id)
    const done = await ok('staff', 'POST', `/bookings/${booking._id}/move-in`, { bedId: ids.spare, moveInDate: today, monthlyRent: 8000, dueDay: 5, firstMonthRent: 8000, depositAmount: 5000 })
    assert.deepEqual([done.rentPending, done.depositPending], [5000, 5000])
    const payment = await mongoose.models.Payment.findOne({ tenant: done.tenantId })
    assert.deepEqual([payment.amount, payment.status, payment.transactionReference], [3000, 'PENDING', '433100000001'])
    const due = await mongoose.models.RentDue.findOne({ tenant: done.tenantId })
    // The same resident may use one transfer again; somebody else may not.
    const another = await mongoose.models.RentDue.findOne({ property: ids.property, tenant: { $ne: due.tenant }, status: { $in: ['PENDING', 'PARTIAL', 'OVERDUE'] } })
    assert.ok(another, 'another resident with pending rent')
    const theirs = await call('staff', 'POST', '/payments', { rentDueId: String(another._id), amount: 100, method: 'UPI', transactionReference: '433100000001', paymentDate: today })
    assert.equal(theirs.status, 409, 'another resident cannot use the same UPI transaction')
    await ok('staff', 'POST', '/payments', { rentDueId: String(due._id), amount: 100, method: 'UPI', transactionReference: '433100000001', paymentDate: today })
    ids.token = done.tenantId
  })

  it('takes many months at move-in: advance rent needs a manager or the owner, a UTR, and at most 12 months', async () => {
    await mongoose.models.Allocation.updateMany({ bed: ids.spare, status: 'ACTIVE' }, { status: 'ENDED', endDate: new Date() })
    await mongoose.models.Bed.updateOne({ _id: ids.spare }, { status: 'AVAILABLE' })
    await mongoose.models.Booking.updateMany({ bed: ids.spare, status: { $in: ['PENDING', 'CONFIRMED'] } }, { status: 'CANCELLED' })
    const booking = await ok('staff', 'POST', '/bookings', { propertyId: ids.property, name: 'Many Months', phone: '9000045777', gender: 'MALE', bedId: ids.spare, expectedMoveInDate: today, monthlyRent: 8000, depositAmount: 5000 })
    await licence(booking._id)
    const base = { bedId: ids.spare, moveInDate: today, monthlyRent: 8000, dueDay: 5, firstMonthRent: 8000, depositAmount: 5000 }
    const three = { amount: 24000, method: 'UPI', reference: '433100000777' }
    assert.equal((await call('staff', 'POST', `/bookings/${booking._id}/move-in`, { ...base, rentNow: three })).status, 403, 'staff cannot take advance rent')
    assert.equal((await call('owner', 'POST', `/bookings/${booking._id}/move-in`, { ...base, rentNow: { amount: 24000, method: 'UPI' } })).status, 400, 'UPI advance needs a UTR')
    assert.equal((await call('owner', 'POST', `/bookings/${booking._id}/move-in`, { ...base, rentNow: { ...three, amount: 8000 * 14 } })).status, 400, 'more than 12 months')
    assert.equal((await mongoose.models.Booking.findById(booking._id)).status, 'PENDING', 'nothing half saved')
    assert.equal((await mongoose.models.Bed.findById(ids.spare)).status, 'AVAILABLE')
    const done = await ok('owner', 'POST', `/bookings/${booking._id}/move-in`, { ...base, rentNow: three })
    assert.equal(done.advanceSaved, 16000)
    const advance = await mongoose.models.Advance.findOne({ tenant: done.tenantId })
    assert.deepEqual([advance.amount, advance.reference], [16000, '433100000777'])
    // Tagged for the month after the move-in month.
    const [y, m] = today.slice(0, 7).split('-').map(Number)
    const next = m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}`
    assert.equal(advance.forMonth, next)
    assert.equal(done.advanceNote, null)
  })

  it('removes an enquiry added by mistake (kept in the database, left out everywhere), but keeps one that booked or moved in', async () => {
    const lead = await ok('owner', 'POST', '/enquiries', { propertyId: ids.property, name: 'Wrong Lead', phone: '9000045811', source: 'WALK_IN' })
    const before = await ok('owner', 'GET', `/enquiries?propertyId=${ids.property}`)
    assert.ok(before.enquiries.some((x) => String(x._id) === String(lead._id)))

    assert.equal((await call('owner', 'DELETE', `/enquiries/${lead._id}`)).status, 200)
    assert.equal((await call('owner', 'GET', `/enquiries/${lead._id}`)).status, 404)
    assert.equal((await call('owner', 'DELETE', `/enquiries/${lead._id}`)).status, 404, 'removing twice')

    const after = await ok('owner', 'GET', `/enquiries?propertyId=${ids.property}`)
    assert.ok(!after.enquiries.some((x) => String(x._id) === String(lead._id)), 'left out of the list')
    const total = (counts) => Object.values(counts || {}).reduce((a, b) => a + Number(b || 0), 0)
    assert.equal(total(after.counts), total(before.counts) - 1, 'left out of the counts')

    // Kept in the database, and the change log says so.
    const stored = await mongoose.models.Enquiry.findOne({ _id: lead._id }).setOptions({ withDeleted: true })
    assert.ok(stored?.deletedAt)
    assert.ok(await mongoose.models.ChangeLog.exists({ action: 'Removed the enquiry of Wrong Lead.' }))

    // The same person can enquire again: the removed one does not count as a duplicate.
    assert.ok((await ok('owner', 'POST', '/enquiries', { propertyId: ids.property, name: 'Wrong Lead', phone: '9000045811', source: 'WALK_IN' }))._id)

    for (const status of ['CONVERTED', 'BOOKED']) {
      const kept = await ok('owner', 'POST', '/enquiries', { propertyId: ids.property, name: `Kept ${status}`, phone: status === 'BOOKED' ? '9000045813' : '9000045812', source: 'WALK_IN' })
      await mongoose.models.Enquiry.updateOne({ _id: kept._id }, { status })
      assert.equal((await call('owner', 'DELETE', `/enquiries/${kept._id}`)).status, 409)
    }
  })

  it('needs to know who referred a referral', async () => {
    const lead = { propertyId: ids.property, name: 'Ref Lead', phone: '9000045690', source: 'REFERRAL' }
    assert.equal((await call('staff', 'POST', '/enquiries', lead)).status, 400)
    assert.equal((await call('staff', 'POST', '/enquiries', { ...lead, referral: { name: 'Someone' } })).status, 400)
    const asha = await mongoose.models.Tenant.findById(ids.tenant)
    assert.equal((await call('staff', 'POST', '/enquiries', { ...lead, phone: asha.phone, referral: { tenantId: ids.tenant, reward: 500 } })).status, 400, 'cannot refer yourself')
    assert.equal((await call('staff', 'POST', '/bookings', { propertyId: ids.property, name: 'Walk Ref', phone: '9000045691', expectedMoveInDate: today, source: 'REFERRAL' })).status, 400)
    const walk = await ok('staff', 'POST', '/bookings', { propertyId: ids.property, name: 'Walk Ref', phone: '9000045691', expectedMoveInDate: today, source: 'REFERRAL', referral: { name: 'Outside Friend', phone: '9000045692', reward: 700 } })
    assert.equal((await ok('staff', 'GET', `/enquiries/${walk.enquiry}`)).referral.name, 'Outside Friend')
    ids.outsideLead = String(walk.enquiry)
  })

  it('takes a resident’s referral reward off their pending rent, once, after approval', async () => {
    const created = await ok('staff', 'POST', '/enquiries', { propertyId: ids.property, name: 'Friend Of Asha', phone: '9000045693', source: 'REFERRAL', referral: { tenantId: ids.tenant, reward: 1000 } })
    assert.equal(created.referral.name, 'Asha Rao')
    const early = await call('manager', 'POST', `/enquiries/${created._id}/referral/apply`)
    assert.equal(early.status, 409, 'not earned before move-in')
    await mongoose.models.Enquiry.updateOne({ _id: created._id }, { status: 'CONVERTED' })

    assert.equal((await call('staff', 'POST', `/enquiries/${created._id}/referral/apply`)).status, 403)
    const listed = (await ok('manager', 'GET', '/enquiries/referrals')).items.find((i) => i._id === created._id)
    assert.deepEqual([listed.state, listed.canGive, listed.reward], ['DUE', true, 1000])
    assert.ok(listed.pendingRent >= 1000)

    const before = await ok('owner', 'GET', '/dashboard/overview')
    const both = await Promise.all([1, 2].map(() => call('manager', 'POST', `/enquiries/${created._id}/referral/apply`)))
    assert.deepEqual(both.map((r) => r.status).sort(), [200, 409], both.map((r) => r.message).join(' | '))
    const after = await ok('owner', 'GET', '/dashboard/overview')
    assert.equal(after.rent.outstanding, before.rent.outstanding - 1000)
    assert.equal(after.payments.thisMonth.amount, before.payments.thisMonth.amount, 'a credit is not income')
    const credited = await mongoose.models.RentDue.find({ tenant: ids.tenant, 'credits.0': { $exists: true } })
    assert.equal(credited.flatMap((d) => d.credits).reduce((s, c) => s + c.amount, 0), 1000)
    const locked = await call('staff', 'PATCH', `/enquiries/${created._id}`, { referral: { name: 'Another', phone: '9000045694', reward: 2000 } })
    assert.equal(locked.status, 409)
  })

  it('pays an outside referrer as an expense', async () => {
    await mongoose.models.Enquiry.updateOne({ _id: ids.outsideLead }, { status: 'CONVERTED' })
    assert.equal((await call('staff', 'POST', `/enquiries/${ids.outsideLead}/referral/pay`, { method: 'CASH' })).status, 403)
    await ok('manager', 'POST', `/enquiries/${ids.outsideLead}/referral/pay`, { method: 'UPI' })
    assert.equal((await call('manager', 'POST', `/enquiries/${ids.outsideLead}/referral/pay`, { method: 'UPI' })).status, 409)
    const expense = await mongoose.models.Expense.findOne({ category: 'MARKETING' })
    assert.equal(expense.amount, 700)
  })

  const photo = (kind) => {
    const form = new FormData()
    form.set('kind', kind)
    form.set('file', new Blob([PNG], { type: 'image/png' }), `${kind}.png`)
    return form
  }

  it('lets whoever manages bookings take ID photos and details, and hides them from others', async () => {
    const { User, StaffAssignment, StoredFile } = mongoose.models
    const { generateAccessToken } = await import('../src/utils/token.js')
    const org = (await mongoose.models.Property.findById(ids.property)).organization
    const user = await User.create({ name: 'Bina Booker', role: 'STAFF', phone: '9000000009', status: 'ACTIVE', organization: org })
    await StaffAssignment.create({
      staff: user._id, property: ids.property, assignedBy: user._id, designation: 'Front desk',
      permissions: ['VIEW_BOOKINGS', 'MANAGE_BOOKINGS', 'VIEW_TENANTS', 'ADD_TENANTS', 'ADD_ALLOCATIONS', 'ADD_DUES'],
    })
    who.booker = generateAccessToken(user)

    const booking = await ok('booker', 'POST', '/bookings', { propertyId: ids.property, name: 'Isha Paper', phone: '9000045695', gender: 'FEMALE', bedId: ids.beds[1], expectedMoveInDate: today, monthlyRent: 7000 })
    ids.papers = booking._id
    const saved = await ok('booker', 'PUT', `/bookings/${booking._id}/details`, { fatherName: 'Ramesh Paper', motherName: 'Sunita Paper', permanentAddress: '12 Lake Road, Jaipur', idType: 'AADHAAR', idNumber: '1234 5678 9012' })
    assert.equal(saved.details.idLast4, '9012')
    assert.equal(JSON.stringify(saved).includes('5678'), false, 'the full ID number is not kept')
    await ok('booker', 'POST', `/bookings/${booking._id}/documents`, photo('PHOTO'))
    const docs = await ok('booker', 'POST', `/bookings/${booking._id}/documents`, photo('ID_FRONT'))
    assert.deepEqual(docs.documents.map((d) => d.kind).sort(), ['ID_FRONT', 'PHOTO'])
    assert.equal(docs.documents[0].fileId, undefined)

    const seenByViewer = await ok('viewer', 'GET', `/bookings/${booking._id}`)
    assert.equal(seenByViewer.kyc, undefined)
    assert.equal((await call('viewer', 'POST', `/bookings/${booking._id}/documents`, photo('ID_BACK'))).status, 403)
    assert.equal((await call('viewer', 'GET', `/bookings/${booking._id}/documents/${docs.documents[0]._id}/file`)).status, 403)
    ids.storedBefore = await StoredFile.countDocuments()
  })

  it('moves the papers to the resident, fills the agreement and signs it on the spot', async () => {
    const done = await ok('booker', 'POST', `/bookings/${ids.papers}/move-in`, { bedId: ids.beds[1], moveInDate: today, monthlyRent: 7000, dueDay: 5, firstMonthRent: 7000, depositAmount: 0 })
    const tenant = await mongoose.models.Tenant.findById(done.tenantId)
    assert.equal(tenant.kyc.details.motherName, 'Sunita Paper')
    assert.equal(tenant.kyc.documents.length, 2)
    assert.equal((await mongoose.models.Booking.findById(ids.papers)).kyc.documents.length, 0)
    assert.equal(await mongoose.models.StoredFile.countDocuments(), ids.storedBefore, 'the same files, not copies')

    const preview = await ok('booker', 'POST', `/tenants/${done.tenantId}/agreement/preview`, {})
    for (const text of ['Ramesh Paper', 'Sunita Paper', '12 Lake Road, Jaipur', '9012']) assert.ok(preview.body.includes(text), text)
    const agreement = await ok('booker', 'POST', `/tenants/${done.tenantId}/agreement`, { terms: preview.terms })
    assert.equal(await mongoose.models.Notification.countDocuments({ type: 'DOCUMENT_TO_SIGN', 'data.documentId': agreement._id }), 0)
    const sign = { signature: SIGNATURE, name: 'Isha Paper', consent: true }
    assert.equal((await ok('booker', 'POST', `/documents/${agreement._id}/sign-in-person`, sign)).status, 'TENANT_SIGNED')
    assert.equal((await call('booker', 'POST', `/documents/${agreement._id}/countersign`, { ...sign, name: 'Bina Booker' })).status, 403)
    assert.equal((await ok('manager', 'POST', `/documents/${agreement._id}/countersign`, { ...sign, name: 'Meena Manager' })).status, 'COMPLETED')

    assert.deepEqual(preview.gaps, [])
    assert.ok(preview.body.includes('Isha Paper, daughter of Ramesh Paper (father)'))
    assert.equal(preview.body.includes('________'), false)
    await ok('booker', 'PUT', `/tenants/${done.tenantId}/kyc`, { bloodGroup: 'B+' })
    // Someone who did not come through a booking still needs the tenant permission.
    const direct = await mongoose.models.Tenant.findOne({ phone: '9000045699' })
    assert.equal((await call('booker', 'PUT', `/tenants/${direct._id}/kyc`, { bloodGroup: 'B+' })).status, 403)
  })

  it('deletes ID photos when a booking is cancelled', async () => {
    const booking = await ok('booker', 'POST', '/bookings', { propertyId: ids.property, name: 'Not Coming', phone: '9000045696', expectedMoveInDate: today })
    const before = await mongoose.models.StoredFile.countDocuments()
    await ok('booker', 'POST', `/bookings/${booking._id}/documents`, photo('ID_FRONT'))
    assert.equal(await mongoose.models.StoredFile.countDocuments(), before + 1)
    await ok('booker', 'PATCH', `/bookings/${booking._id}/cancel`, {})
    assert.equal(await mongoose.models.StoredFile.countDocuments(), before)
  })

  it('draws the room map floor by floor, showing names only to those allowed', async () => {
    const full = await ok('owner', 'GET', `/rooms/map?propertyId=${ids.property}`)
    const room = full.properties[0].floors[0].rooms[0]
    assert.deepEqual([full.properties[0].floors[0].floor, room.roomNumber], [1, '101'])
    const beds = Object.fromEntries(room.beds.map((b) => [b.bedNumber, b]))
    assert.equal(beds.A.state, 'OCCUPIED')
    assert.equal(beds.A.resident.name, 'Asha Rao')
    assert.equal(beds.A.monthlyRent, 8000)
    assert.equal(beds.C.state, 'VACATING')
    assert.equal(beds.C.booking.name, 'Later Booker')
    assert.equal(beds.C.bookable, false)
    assert.equal(Object.values(full.counts).reduce((a, b) => a + b, 0), room.beds.length)

    const { User, StaffAssignment } = mongoose.models
    const { generateAccessToken } = await import('../src/utils/token.js')
    const org = (await mongoose.models.Property.findById(ids.property)).organization
    const cleaner = await User.create({ name: 'Rooms Only', role: 'STAFF', phone: '9000000010', status: 'ACTIVE', organization: org })
    await StaffAssignment.create({ staff: cleaner._id, property: ids.property, assignedBy: cleaner._id, designation: 'Housekeeping', permissions: ['VIEW_ROOMS'] })
    who.cleaner = generateAccessToken(cleaner)
    const limited = await ok('cleaner', 'GET', '/rooms/map')
    const text = JSON.stringify(limited)
    for (const secret of ['Asha', '9000045670', 'Later Booker', 'monthlyRent', 'pending']) assert.equal(text.includes(secret), false, secret)
    assert.equal(limited.properties[0].floors[0].rooms[0].beds[0].state, 'OCCUPIED')
    assert.equal((await call('viewer', 'GET', '/rooms/map')).status, 403)
  })

  it('adds a floor, a room on it and a bed in the room', async () => {
    assert.equal((await call('cleaner', 'POST', '/rooms/floors', { propertyId: ids.property, floor: 4 })).status, 403)
    await ok('manager', 'POST', '/rooms/floors', { propertyId: ids.property, floor: 4 })
    assert.equal((await call('manager', 'POST', '/rooms/floors', { propertyId: ids.property, floor: 4 })).status, 409)
    assert.equal((await call('manager', 'POST', '/rooms/floors', { propertyId: ids.property, floor: 1 })).status, 409, 'floor 1 already has a room')
    const floors = async () => (await ok('manager', 'GET', `/rooms/map?propertyId=${ids.property}`)).properties[0]
    assert.deepEqual((await floors()).floors.map((f) => [f.floor, f.rooms.length]), [[1, 1], [4, 0]])
    assert.equal((await floors()).canAddRooms, true)
    assert.equal((await ok('cleaner', 'GET', '/rooms/map')).properties[0].canAddRooms, false)

    const room = await ok('manager', 'POST', '/rooms', { propertyId: ids.property, roomNumber: '401', floor: 4, type: 'SINGLE', capacity: 1 })
    const roomId = room.room?._id || room._id
    await ok('manager', 'POST', `/beds/room/${roomId}`, { bedNumber: 'A' })
    assert.equal((await call('manager', 'POST', `/beds/room/${roomId}`, { bedNumber: 'B' })).status, 409, 'the room is full')
    await ok('manager', 'PUT', `/rooms/${roomId}`, { capacity: 2 })
    await ok('manager', 'POST', `/beds/room/${roomId}`, { bedNumber: 'B' })
    assert.equal((await floors()).floors[1].rooms[0].beds.length, 2)
    assert.equal((await call('manager', 'DELETE', `/rooms/floors/${ids.property}/4`)).status, 409)
    await ok('manager', 'POST', '/rooms/floors', { propertyId: ids.property, floor: 5 })
    await ok('manager', 'DELETE', `/rooms/floors/${ids.property}/5`)
    assert.equal((await floors()).floors.some((f) => f.floor === 5), false)
  })

  it('works out the move-out date from the agreement and keeps one typed by hand', async () => {
    const booking = await ok('staff', 'POST', '/bookings', { propertyId: ids.property, name: 'Term Person', phone: '9000045701', expectedMoveInDate: today, agreementMonths: 6, lockInMonths: 2 })
    const { agreementEndDay } = await import('../src/utils/agreementDates.js')
    assert.equal(booking.expectedMoveOutDate.slice(0, 10), agreementEndDay(today, 6))
    const longer = await ok('staff', 'PATCH', `/bookings/${booking._id}`, { agreementMonths: 12 })
    assert.equal(longer.expectedMoveOutDate.slice(0, 10), agreementEndDay(today, 12))
    const typed = await ok('staff', 'PATCH', `/bookings/${booking._id}`, { expectedMoveOutDate: agreementEndDay(today, 3) })
    assert.equal(typed.expectedMoveOutDate.slice(0, 10), agreementEndDay(today, 3))
    const kept = await ok('staff', 'PATCH', `/bookings/${booking._id}`, { lockInMonths: 1 })
    assert.equal(kept.expectedMoveOutDate.slice(0, 10), agreementEndDay(today, 3))
    assert.equal((await call('staff', 'PATCH', `/bookings/${booking._id}`, { lockInMonths: 30 })).status, 400)
    await ok('staff', 'PATCH', `/bookings/${booking._id}/cancel`, {})

    const moved = await mongoose.models.Tenant.findById(ids.walkIn)
    assert.ok(moved.agreementEndDate, 'moving in records when the agreement ends')
    assert.equal(moved.agreementMonths, 11)
  })

  it('tells residents a month ahead, once, and gives the owner and manager the count', async () => {
    const { Tenant, MessageLog, Notification, NotificationSettings } = mongoose.models
    const { addDays } = await import('../src/utils/passRules.js')
    const { addMonthsToDay } = await import('../src/utils/agreementDates.js')
    const { sendAgreementReminders, sendAgreementSummary } = await import('../src/services/agreementEndingService.js')
    const org = (await mongoose.models.Property.findById(ids.property)).organization
    await Tenant.updateMany({ organization: org }, { agreementEndDate: null })
    const set = (id, day, extra = {}) => Tenant.updateOne({ _id: id }, { agreementEndDate: new Date(day), status: 'ACTIVE', expectedMoveOutDate: null, ...extra })
    await set(ids.tenant, addDays(today, 20))
    await set(ids.walkIn, addDays(today, -3))
    await set(ids.token, addDays(addMonthsToDay(today, 1), 5)) // more than a month away
    await NotificationSettings.updateOne({ organization: org }, { $set: { channels: { inApp: true, whatsapp: true, sms: false, email: false } } }, { upsert: true })
    const settings = await NotificationSettings.findOne({ organization: org }).lean()

    assert.equal(await sendAgreementReminders(org, settings), 1)
    assert.equal(await sendAgreementReminders(org, settings), 0, 'told once')
    const message = await MessageLog.findOne({ type: 'AGREEMENT_ENDING' })
    assert.equal(String(message.tenant), ids.tenant)
    assert.match(message.body, /ends on .*If you plan to leave/s)

    assert.equal(await sendAgreementSummary(org, settings), 2, 'owner and manager')
    assert.equal(await sendAgreementSummary(org, settings), 0, 'once a month')
    const note = await Notification.findOne({ type: 'AGREEMENT_SUMMARY' })
    assert.match(note.message, /1 already ended/)

    const list = await ok('manager', 'GET', '/agreements/ending')
    assert.equal(list.counts.ended, 1)
    assert.equal(list.items.find((i) => i.tenant._id === ids.tenant).toldOn, today)
    assert.equal(list.counts.ended + list.counts.thisMonth + list.counts.nextMonth, list.items.length)
    assert.equal((await call('cleaner', 'GET', '/agreements/ending')).status, 200)
    assert.equal((await ok('cleaner', 'GET', '/agreements/ending')).items.length, 0, 'no tenant permission, nothing shown')

    assert.equal(await sendAgreementReminders(org, { ...settings, agreements: false }), 0)
  })

  it('sends WhatsApp templates once the owner adds their ids', async () => {
    const { deliver } = await import('../src/messaging/deliveryService.js')
    const MessageLog = (await import('../src/models/MessageLog.js')).default
    const org = (await mongoose.models.Property.findById(ids.property)).organization
    const SID = `HX${'ab'.repeat(16)}`
    const channels = { inApp: true, whatsapp: true, sms: false, email: false }

    assert.equal((await call('manager', 'PUT', '/notification-settings', { channels })).status, 403)
    assert.equal((await call('owner', 'PUT', '/notification-settings', { whatsappTemplates: { rent_overdue: 'HX1' } })).status, 400)
    await ok('owner', 'PUT', '/notification-settings', { channels, whatsappTemplates: { rent_overdue: ` ${SID} `, rent_due_today: '' } })
    const page = await ok('owner', 'GET', '/notification-settings')
    assert.deepEqual(page.settings.whatsappTemplates, { rent_overdue: SID })
    assert.ok(page.whatsappTemplates.length >= 20)

    const realFetch = globalThis.fetch
    const sent = []
    Object.assign(process.env, { WHATSAPP_PROVIDER: 'twilio', TWILIO_ACCOUNT_SID: 'ACtest', TWILIO_AUTH_TOKEN: 'test', TWILIO_WHATSAPP_FROM: '+14155238886' })
    // Twilio is pretended: nothing leaves this computer.
    globalThis.fetch = async (url, options) => {
      if (!String(url).startsWith('https://api.twilio.com/')) return realFetch(url, options)
      sent.push(new URLSearchParams(options.body))
      return { ok: true, status: 201, json: async () => ({ sid: 'SMtest' }) }
    }
    try {
      const send = (type, dedupeKey, extra = {}) =>
        deliver({ organization: org, type, to: { phone: '9000045670' }, dedupeKey, vars: { name: 'Asha', balance: 8000, billingMonth: '2026-11', property: 'E2E House', dueDate: '2026-11-05', daysOverdue: 2, daysLeft: 0, ...extra } })

      const [overdue] = await send('RENT_OVERDUE', 'wa-overdue')
      assert.equal(overdue.status, 'SENT')
      assert.equal(sent[0].get('ContentSid'), SID)
      assert.match((await MessageLog.findOne({ dedupeKey: 'wa-overdue:WHATSAPP' })).body, /Hi Asha, your rent of Rs\. 8,000/)

      const [missing] = await send('RENT_REMINDER', 'wa-today')
      assert.equal(missing.status, 'SKIPPED')
      assert.equal(sent.length, 1)

      // Once the id is added the same reminder goes out, and only once.
      await ok('owner', 'PUT', '/notification-settings', { whatsappTemplates: { rent_overdue: SID, rent_due_today: SID } })
      assert.equal((await send('RENT_REMINDER', 'wa-today'))[0].status, 'SENT')
      assert.deepEqual(await send('RENT_REMINDER', 'wa-today'), [])
      assert.equal(sent.length, 2)

      // A private link is sent but never stored.
      await ok('owner', 'PUT', '/notification-settings', { whatsappTemplates: { resident_form_link: SID } })
      const link = 'https://example.com/r/secret-token'
      await deliver({ organization: org, type: 'RESIDENT_FORM_LINK', to: { phone: '9000045670' }, vars: { name: 'Asha', property: 'E2E House', link }, redact: [link] })
      assert.match(sent[2].get('ContentVariables'), /secret-token/)
      assert.doesNotMatch((await MessageLog.findOne({ type: 'RESIDENT_FORM_LINK' }).sort({ createdAt: -1 })).body, /secret-token/)

      await ok('owner', 'PUT', '/notification-settings', { whatsappTemplates: {} })
      assert.deepEqual((await ok('owner', 'GET', '/notification-settings')).settings.whatsappTemplates || {}, {})
    } finally {
      globalThis.fetch = realFetch
      process.env.WHATSAPP_PROVIDER = 'console'
    }
  })

  it('deletes rooms and beds, keeping past records', async () => {
    const { Bed, Room, Allocation } = mongoose.models
    const add = async (roomNumber) => {
      const made = await ok('owner', 'POST', '/rooms', { propertyId: ids.property, roomNumber, floor: 7, type: 'DOUBLE', capacity: 2 })
      const room = made.room || made
      const beds = []
      for (const bedNumber of ['A', 'B']) {
        const bed = await ok('owner', 'POST', `/beds/room/${room._id}`, { bedNumber })
        beds.push((bed.bed || bed)._id)
      }
      return { id: room._id, beds }
    }
    const onMap = async (roomNumber) => {
      const map = await ok('owner', 'GET', `/rooms/map?propertyId=${ids.property}`)
      return map.properties[0].floors.flatMap((f) => f.rooms).find((r) => r.roomNumber === roomNumber)
    }

    // Never used: erased completely.
    const fresh = await add('701')
    assert.equal((await call('viewer', 'DELETE', `/beds/${fresh.beds[0]}/permanent`)).status, 403)
    assert.equal((await ok('owner', 'DELETE', `/beds/${fresh.beds[0]}/permanent`)).recordsKept, false)
    assert.equal(await Bed.countDocuments({ _id: fresh.beds[0] }), 0)
    assert.equal((await onMap('701')).beds.length, 1)
    assert.equal((await ok('owner', 'DELETE', `/rooms/${fresh.id}/permanent`)).recordsKept, false)
    assert.equal(await Room.countDocuments({ _id: fresh.id }), 0)
    assert.equal(await Bed.countDocuments({ room: fresh.id }), 0)
    const map = await ok('owner', 'GET', `/rooms/map?propertyId=${ids.property}`)
    assert.ok(map.properties[0].floors.some((f) => f.floor === 7), 'the empty floor stays until removed')

    // Someone staying or booked: refused.
    const used = await add('702')
    const org = (await mongoose.models.Property.findById(ids.property)).organization
    const stay = await Allocation.create({ organization: org, property: ids.property, tenant: ids.tenant, room: used.id, bed: used.beds[0], startDate: new Date(today), status: 'ENDED' })
    await Bed.updateOne({ _id: used.beds[0] }, { status: 'OCCUPIED' })
    assert.equal((await call('owner', 'DELETE', `/beds/${used.beds[0]}/permanent`)).status, 409)
    assert.equal((await call('owner', 'DELETE', `/rooms/${used.id}/permanent`)).status, 409)
    assert.equal(await Bed.countDocuments({ room: used.id, deletedAt: null }), 2, 'nothing was removed')

    // Past records only: hidden everywhere, history kept, and the number is free again.
    await Bed.updateOne({ _id: used.beds[0] }, { status: 'AVAILABLE' })
    assert.equal((await ok('owner', 'DELETE', `/rooms/${used.id}/permanent`)).recordsKept, true)
    assert.equal(await onMap('702'), undefined)
    assert.equal((await call('owner', 'GET', `/rooms/${used.id}`)).status, 404)
    assert.equal((await call('owner', 'GET', `/beds/${used.beds[0]}`)).status, 404)
    assert.equal((await call('owner', 'PUT', `/rooms/${used.id}`, { status: 'ACTIVE' })).status, 404)
    const listed = await ok('owner', 'GET', `/rooms?propertyId=${ids.property}&status=ALL`)
    assert.ok(!(listed.rooms || listed).some((r) => r._id === used.id))
    const history = await Allocation.findById(stay._id).populate('room bed')
    assert.match(history.room.roomNumber, /^702 \(del /)
    assert.match(history.bed.bedNumber, /^A \(del /)
    await add('702')
  })

  it('fills ID details from PAN and DigiLocker through Setu', async () => {
    const IdCheck = (await import('../src/models/IdCheck.js')).default
    const body = { propertyId: ids.property, pan: 'abcde1234a', consent: true }

    assert.deepEqual(await ok('staff', 'GET', '/id-check/status'), { pan: false, aadhaar: false })
    assert.equal((await call('staff', 'POST', '/id-check/pan', body)).status, 503)

    const realFetch = globalThis.fetch
    const seen = []
    let signedIn = false
    Object.assign(process.env, { SETU_BASE_URL: 'https://setu.invalid', SETU_CLIENT_ID: 'id', SETU_CLIENT_SECRET: 'secret-value', SETU_PAN_PRODUCT_ID: 'pan-product', SETU_DIGILOCKER_PRODUCT_ID: 'dl-product' })
    // Setu is pretended: nothing leaves this computer.
    globalThis.fetch = async (url, options) => {
      if (!String(url).startsWith('https://setu.invalid/')) return realFetch(url, options)
      const path = new URL(url).pathname
      seen.push({ path, headers: options.headers, body: options.body && JSON.parse(options.body) })
      const answer = (status, data) => new Response(JSON.stringify(data), { status })
      if (path === '/api/verify/pan') {
        const { pan } = JSON.parse(options.body)
        if (pan === 'ABCDE1234A') return answer(200, { verification: 'success', data: { full_name: 'ASHA RAO', category: 'Individual' } })
        if (pan === 'ABCDE1234B') return answer(200, { verification: 'failed', message: 'PAN is invalid' })
        if (pan === 'ABCDE1234C') return answer(401, { error: { code: 'unauthorized' } })
        return answer(404, {})
      }
      if (path === '/api/digilocker/') return answer(200, { id: 'req-12345678', status: 'unauthenticated', url: 'https://digilocker.example/sign-in', validUpto: new Date(Date.now() + 600000).toISOString() })
      if (path.endsWith('/status')) return answer(200, { id: 'req-12345678', status: signedIn ? 'authenticated' : 'unauthenticated' })
      if (path.endsWith('/aadhaar')) return answer(200, { status: 'complete', aadhaar: { name: 'Asha Rao', gender: 'F', dateOfBirth: '05-06-2001', maskedNumber: 'xxxx-xxxx-1234', address: { careOf: 'S/O Mohan Rao', district: 'Gurugram' } } })
      return answer(200, { success: true })
    }
    try {
      assert.equal((await call('viewer', 'POST', '/id-check/pan', body)).status, 403, 'needs the booking permission')
      assert.equal((await call('staff', 'POST', '/id-check/pan', { ...body, consent: false })).status, 400)
      assert.equal((await call('staff', 'POST', '/id-check/pan', { ...body, pan: '123412341234' })).status, 400)
      assert.equal(seen.length, 0, 'nothing is sent without permission or a proper number')

      const pan = await ok('staff', 'POST', '/id-check/pan', body)
      assert.deepEqual([pan.name, pan.papers], ['Asha Rao', { idType: 'PAN', idNumber: 'ABCDE1234A' }])
      assert.equal(seen[0].headers['x-product-instance-id'], 'pan-product')
      assert.equal(seen[0].body.consent, 'Y')
      assert.ok(seen[0].body.reason.length >= 20)
      assert.equal((await call('staff', 'POST', '/id-check/pan', { ...body, pan: 'ABCDE1234B' })).status, 422)
      assert.equal((await call('staff', 'POST', '/id-check/pan', { ...body, pan: 'ZZZZZ9999Z' })).status, 404)
      const refused = await call('staff', 'POST', '/id-check/pan', { ...body, pan: 'ABCDE1234C' })
      assert.equal(refused.status, 502, 'a wrong key must not sign the user out')
      assert.doesNotMatch(JSON.stringify(refused), /secret-value/)

      const started = await ok('staff', 'POST', '/id-check/aadhaar', { propertyId: ids.property })
      assert.equal(started.url, 'https://digilocker.example/sign-in')
      assert.deepEqual(await ok('staff', 'GET', `/id-check/aadhaar/${started.id}`), { state: 'WAITING' })
      assert.equal((await call('manager', 'GET', `/id-check/aadhaar/${started.id}`)).status, 404, 'only whoever started it')
      signedIn = true
      const done = await ok('staff', 'GET', `/id-check/aadhaar/${started.id}`)
      assert.equal(done.person.papers.idNumber, '1234')
      assert.equal(done.person.papers.fatherName, 'Mohan Rao')
      assert.ok(seen.some((s) => s.path.endsWith('/revoke')), 'DigiLocker access is given up')
      assert.equal(await IdCheck.countDocuments(), 0)
      assert.equal((await call('staff', 'GET', `/id-check/aadhaar/${started.id}`)).status, 404)
    } finally {
      globalThis.fetch = realFetch
      for (const key of ['SETU_BASE_URL', 'SETU_CLIENT_ID', 'SETU_CLIENT_SECRET', 'SETU_PAN_PRODUCT_ID', 'SETU_DIGILOCKER_PRODUCT_ID']) delete process.env[key]
    }
  })

  it('edits a room, within what its beds and residents allow', async () => {
    const made = await ok('owner', 'POST', '/rooms', { propertyId: ids.property, roomNumber: '801', floor: 8, type: 'DOUBLE', capacity: 2 })
    const room = (made.room || made)._id
    const beds = []
    for (const bedNumber of ['A', 'B']) {
      const bed = await ok('owner', 'POST', `/beds/room/${room}`, { bedNumber })
      beds.push((bed.bed || bed)._id)
    }
    assert.equal((await call('viewer', 'PUT', `/rooms/${room}`, { roomNumber: '802' })).status, 403)
    assert.equal((await call('owner', 'PUT', `/rooms/${room}`, { capacity: 1 })).status, 409, 'fewer places than beds')
    assert.equal((await call('owner', 'PUT', `/rooms/${room}`, { roomNumber: '101' })).status, 409, 'number already used')

    await mongoose.models.Bed.updateOne({ _id: beds[0] }, { status: 'OCCUPIED' })
    assert.equal((await call('owner', 'PUT', `/rooms/${room}`, { status: 'INACTIVE' })).status, 409, 'someone is staying')
    await ok('owner', 'PUT', `/rooms/${room}`, { roomNumber: '802', floor: 9, type: 'TRIPLE', capacity: 3 })
    const map = await ok('owner', 'GET', `/rooms/map?propertyId=${ids.property}`)
    assert.equal(map.properties[0].canEditRooms, true)
    const shown = map.properties[0].floors.find((f) => f.floor === 9).rooms[0]
    assert.deepEqual([shown.roomNumber, shown.type, shown.capacity], ['802', 'TRIPLE', 3])

    await mongoose.models.Bed.updateOne({ _id: beds[0] }, { status: 'AVAILABLE' })
    await ok('owner', 'PUT', `/rooms/${room}`, { status: 'INACTIVE' })
  })

  it('lists tenants as cards, showing money only to those allowed', async () => {
    const cards = (await ok('owner', 'GET', '/tenants/cards?status=ALL')).tenants
    const asha = cards.find((t) => t._id === ids.tenant)
    assert.ok(asha.name && asha.phone && asha.property.name)
    assert.ok('stay' in asha && 'rent' in asha && 'pending' in asha && 'deposit' in asha)
    assert.ok(!('kyc' in asha), 'no ID details in the list')
    const { Allocation, RentDue, Tenant } = mongoose.models
    const here = await Allocation.findOne({ tenant: ids.tenant, status: 'ACTIVE' }).populate('room bed')
    if (here) assert.deepEqual([asha.stay.roomNumber, asha.stay.bedNumber], [here.room.roomNumber, here.bed.bedNumber])
    const dues = await RentDue.find({ tenant: ids.tenant, status: { $in: ['PENDING', 'PARTIAL', 'OVERDUE'] } })
    assert.equal(asha.pending.amount, dues.reduce((sum, d) => sum + d.amount - d.paidAmount, 0))
    const withPhoto = await Tenant.findOne({ 'kyc.documents.kind': 'PHOTO' })
    if (withPhoto) assert.ok(cards.find((t) => t._id === String(withPhoto._id)).photoId)

    // This staff member may see tenants but neither money nor deposits.
    const limited = (await ok('viewer', 'GET', '/tenants/cards?status=ALL')).tenants.find((t) => t._id === ids.tenant)
    assert.ok(limited.name)
    assert.ok(!('rent' in limited) && !('pending' in limited) && !('deposit' in limited))
    assert.equal((await call('cleaner', 'GET', '/tenants/cards')).status, 403)
  })

  // --- sign-in: a short access token and a refresh token ---------------------------------------------
  const EMAIL = 'business_owner1@livana-e2e.test'
  const cookieOf = (response, name) => {
    const line = response.headers.getSetCookie().find((c) => c.startsWith(`${name}=`)) || ''
    return { value: line.slice(name.length + 1).split(';')[0], maxAge: Number(/Max-Age=(\d+)/i.exec(line)?.[1]), path: /Path=([^;]+)/i.exec(line)?.[1], httpOnly: /HttpOnly/i.test(line) }
  }
  const auth = async (path, { body, cookie } = {}) => {
    const response = await fetch(`${base}/api/auth/${path}`, { method: 'POST', headers: { ...(body ? { 'content-type': 'application/json' } : {}), ...(cookie ? { cookie } : {}) }, body: body ? JSON.stringify(body) : undefined })
    return { status: response.status, access: cookieOf(response, 'livana_token'), refresh: cookieOf(response, 'livana_refresh') }
  }
  const signIn = (extra = {}) => auth('login', { body: { identifier: EMAIL, password: 'Session-Test-1', ...extra } })
  const renew = (token) => auth('refresh', { cookie: `livana_refresh=${token}` })
  const opens = async (access) => { who.session = access; return (await call('session', 'GET', '/auth/me')).status }
  const day = 24 * 60 * 60

  it('signs in with a 15 minute access token and a refresh token for 2 days of use', async () => {
    const bcrypt = (await import('bcryptjs')).default
    const jwt = (await import('jsonwebtoken')).default
    await mongoose.models.User.updateOne({ email: EMAIL }, { passwordHash: await bcrypt.hash('Session-Test-1', 4) })
    // The old "keep me signed in" choice is gone: every sign-in is the same.
    for (const [extra, days] of [[{}, 2], [{ rememberMe: false }, 2], [{ rememberMe: true }, 2]]) {
      const result = await signIn(extra)
      const claims = jwt.decode(result.access.value)
      assert.deepEqual([result.status, result.access.maxAge, claims.exp - claims.iat, claims.typ], [200, 900, 900, 'access'])
      assert.ok(result.refresh.maxAge <= days * day && result.refresh.maxAge > days * day - 60, `${result.refresh.maxAge}`)
      assert.deepEqual([result.access.path, result.access.httpOnly, result.refresh.path, result.refresh.httpOnly], ['/', true, '/api/auth', true])
    }
    assert.equal((await signIn({ rememberMe: 'yes' })).status, 400)
    // The database keeps only a fingerprint of each refresh token.
    const RefreshSession = (await import('../src/models/RefreshSession.js')).default
    const { refresh } = await signIn()
    assert.equal(await RefreshSession.countDocuments({ tokenHash: refresh.value }), 0)
  })

  it('refuses a token that is not an access token, and one that has run out', async () => {
    const jwt = (await import('jsonwebtoken')).default
    const user = await mongoose.models.User.findOne({ email: EMAIL })
    const claims = { userId: String(user._id), role: user.role, tv: user.tokenVersion }
    // The kind of long-lived token used before refresh tokens.
    assert.equal(await opens(jwt.sign(claims, process.env.JWT_SECRET, { expiresIn: '15d' })), 401)
    assert.equal(await opens(jwt.sign({ ...claims, typ: 'access' }, process.env.JWT_SECRET, { expiresIn: -10 })), 401)
    // A refresh token does not open anything by itself.
    assert.equal(await opens((await signIn()).refresh.value), 401)
  })

  it('swaps the refresh token for a new one and slides the two days forward', async () => {
    const RefreshSession = (await import('../src/models/RefreshSession.js')).default
    const first = await signIn({ rememberMe: true })
    const second = await renew(first.refresh.value)
    assert.equal(second.status, 200)
    assert.notEqual(second.refresh.value, first.refresh.value)
    assert.equal(await opens(second.access.value), 200)
    const family = await RefreshSession.find().sort({ createdAt: -1 }).limit(2)
    assert.equal(family[0].family, family[1].family)
    // Using the app starts the two quiet days again.
    await RefreshSession.updateOne({ _id: family[1]._id }, { $set: { expiresAt: new Date(Date.now() + 60 * 60 * 1000) } })
    const slid = await renew(second.refresh.value)
    assert.ok(slid.refresh.maxAge > 2 * day - 60 && slid.refresh.maxAge <= 2 * day, `${slid.refresh.maxAge}`)
    const newest = await RefreshSession.findOne().sort({ createdAt: -1 })
    assert.ok(newest.expiresAt.getTime() > Date.now() + 47 * 60 * 60 * 1000)

    // Two tabs at the same moment: the second gets an access token and no new refresh token.
    const tab = await renew(first.refresh.value)
    assert.deepEqual([tab.status, tab.refresh.value], [200, ''])
    assert.equal(await opens(tab.access.value), 200)

    // The same old token much later is a copy being replayed: the whole sign-in ends.
    await RefreshSession.updateMany({ family: family[0].family, usedAt: { $ne: null } }, { $set: { usedAt: new Date(Date.now() - 60000) } })
    assert.equal((await renew(first.refresh.value)).status, 401)
    assert.equal((await renew(second.refresh.value)).status, 401)
    assert.equal(await RefreshSession.countDocuments({ family: family[0].family }), 0)

    assert.equal((await renew('made-up')).status, 401)
    assert.equal((await auth('refresh')).status, 401)
  })

  it('ends the sign-in on the server at sign out, even after the access token has run out', async () => {
    const here = await signIn({ rememberMe: true })
    const elsewhere = await signIn({ rememberMe: true })
    const renewed = await renew(here.refresh.value)
    const out = await auth('logout', { cookie: `livana_refresh=${renewed.refresh.value}` })
    assert.deepEqual([out.status, out.access.value, out.refresh.value], [200, '', ''])
    for (const token of [renewed.refresh.value, here.refresh.value]) assert.equal((await renew(token)).status, 401)
    // Other devices stay signed in.
    assert.equal((await renew(elsewhere.refresh.value)).status, 200)
  })

  it('ends every sign-in at once when the password is reset, the account is switched off, or time is up', async () => {
    const RefreshSession = (await import('../src/models/RefreshSession.js')).default
    const reset = await signIn({ rememberMe: true })
    await mongoose.models.User.updateOne({ email: EMAIL }, { $inc: { tokenVersion: 1 } })
    assert.equal(await opens(reset.access.value), 401)
    assert.equal((await renew(reset.refresh.value)).status, 401)

    const off = await signIn({ rememberMe: true })
    await mongoose.models.User.updateOne({ email: EMAIL }, { $set: { status: 'SUSPENDED' } })
    assert.equal((await renew(off.refresh.value)).status, 401)
    await mongoose.models.User.updateOne({ email: EMAIL }, { $set: { status: 'ACTIVE' } })

    const late = await signIn()
    await RefreshSession.updateMany({}, { $set: { expiresAt: new Date(Date.now() - 1000) } })
    assert.equal((await renew(late.refresh.value)).status, 401)

    // The owner signs in again for the tests that follow.
    const { generateAccessToken } = await import('../src/utils/token.js')
    who.owner = generateAccessToken(await mongoose.models.User.findOne({ email: EMAIL }))
  })

  it('builds the home screen for staff by their permissions', async () => {
    const { periodFor } = await import('../src/modules/dashboard/dashboardHomeService.js')
    assert.deepEqual(periodFor('2026-03', '2026-03-31').previous, { month: '2026-02', from: '2026-02-01', to: '2026-02-28' })
    assert.deepEqual([periodFor('2026-11', '2026-11-05').days.length, periodFor('2026-11', '2026-11-05').previous.to], [5, '2026-10-05'])
    assert.deepEqual([periodFor('2026-10', '2026-11-05').days.length, periodFor('2026-10', '2026-11-05').previous.to], [31, '2026-09-30'])
    assert.equal(periodFor('2026-01', '2026-02-02').previous.month, '2025-12')

    const home = await ok('owner', 'GET', '/dashboard/home')
    const month = today.slice(0, 7)
    const { Payment, Expense, RentDue } = mongoose.models
    const { monthRange } = await import('../src/utils/moneyDates.js')
    const { start, end } = monthRange(month)
    const org = (await mongoose.models.Property.findById(ids.property)).organization
    const total = async (Model, match, expression = '$amount') => (await Model.aggregate([{ $match: { organization: org, ...match } }, { $group: { _id: null, v: { $sum: expression } } }]))[0]?.v || 0
    // A month's collection is rent paid for that month's bills (whenever paid). Security received is shown
    // apart: it is held for the resident and is not income.
    const rentFor = (await Payment.find({ organization: org, status: 'VERIFIED', notes: { $ne: 'Adjusted from security deposit' } }).populate('rentDue', 'billingMonth').lean())
      .filter((p) => p.rentDue?.billingMonth === month).reduce((s, p) => s + p.amount, 0)
    const securityIn = (await mongoose.models.Deposit.find({ organization: org }).lean())
      .flatMap((d) => (d.receipts?.length ? d.receipts.map((r) => [r.receivedOn, r.amount]) : [[d.receivedOn, d.amount]]))
      .filter(([day]) => String(day).startsWith(month)).reduce((s, [, amount]) => s + amount, 0)
    assert.equal(home.collection.total, rentFor)
    assert.equal(home.collection.security, securityIn)
    assert.equal(home.expenses.total, await total(Expense, { status: 'ACTIVE', expenseDate: { $gte: start, $lt: end } }))
    assert.equal(home.net.total, home.collection.total - home.expenses.total)
    // Only bills due up to the month chosen at the top.
    assert.equal(home.dues.rent, await total(RentDue, { status: { $in: ['PENDING', 'PARTIAL', 'OVERDUE'] }, billingMonth: { $lte: month } }, { $subtract: ['$amount', '$paidAmount'] }))
    assert.equal(home.dues.total, home.dues.rent + home.dues.security)
    // The daily line is money received each day, which is not the same thing as the month's collection.
    assert.ok(home.series.every((d) => d.collection >= 0))
    assert.equal(home.series.reduce((s, d) => s + d.expenses, 0), home.expenses.total)
    const b = home.beds
    assert.equal(b.occupied + b.vacant + b.reserved + b.maintenance, b.total)
    assert.equal(home.properties.reduce((s, p) => s + p.collection, 0), home.collection.total)
    assert.ok(home.recentCollections.every((p) => p.tenant.name && p.amount > 0))

    const limited = await ok('viewer', 'GET', '/dashboard/home')
    assert.deepEqual([limited.collection, limited.expenses, limited.dues, limited.net], [null, null, null, null])
    assert.deepEqual([limited.recentCollections, limited.topDues], [[], []])
    assert.ok(limited.tenants && limited.properties.every((p) => !('collection' in p) && !('dues' in p)))
    assert.equal((await call('owner', 'GET', '/dashboard/home?month=2999-01')).status, 400)
    assert.equal((await call('viewer', 'GET', '/dashboard/home?propertyId=aaaaaaaaaaaaaaaaaaaaaaaa')).status, 403)
  })

  it('builds a resident’s home screen from their own records only', async () => {
    const User = mongoose.models.User
    const tenant = await mongoose.models.Tenant.findById(ids.tenant)
    let account = tenant.user && (await User.findById(tenant.user))
    if (!account) {
      account = await User.create({ name: tenant.name, phone: '9000000777', email: 'resident-home@livana-e2e.test', role: 'TENANT', status: 'ACTIVE', organization: tenant.organization })
      await mongoose.models.Tenant.updateOne({ _id: tenant._id }, { user: account._id })
    }
    const { generateAccessToken } = await import('../src/utils/token.js')
    who.resident = generateAccessToken(account)
    const home = await ok('resident', 'GET', '/me/dashboard')
    assert.equal(home.name, tenant.name)
    const dues = await mongoose.models.RentDue.find({ tenant: tenant._id, status: { $in: ['PENDING', 'PARTIAL', 'OVERDUE'] } })
    assert.equal(home.dues.total, dues.reduce((s, d) => s + d.amount - d.paidAmount, 0))
    const own = await mongoose.models.Payment.find({ tenant: tenant._id }).distinct('_id')
    assert.ok(home.payments.every((p) => own.map(String).includes(p._id)))
    assert.equal(home.food.meals.length, 4)
    assert.ok(home.contact?.phone)
    assert.equal((await call('owner', 'GET', '/me/dashboard')).status, 403)
    assert.equal((await call('resident', 'GET', '/dashboard/home')).status, 403)
  })

  it('shows property and manager cards that agree with the home screen', async () => {
    const home = await ok('owner', 'GET', '/dashboard/home')
    const cards = (await ok('owner', 'GET', '/properties/cards')).properties
    assert.equal(cards.length, home.properties.length)
    const card = cards.find((p) => p._id === ids.property)
    assert.deepEqual([card.collection, card.dues, card.beds], (({ collection, dues, beds }) => [collection, dues, beds])(home.properties.find((p) => p._id === ids.property)))
    assert.ok(card.rooms > 0 && card.residents > 0 && card.managers.some((m) => m.name === 'Meena Manager'))
    const limited = (await ok('viewer', 'GET', '/properties/cards')).properties[0]
    assert.ok(!('collection' in limited) && !('dues' in limited))

    const team = await ok('owner', 'GET', '/managers/cards')
    const meena = team.managers.find((m) => m.name === 'Meena Manager')
    assert.equal(meena.looksAfter.residents, card.residents)
    assert.ok(meena.thisMonth.verifiedCount >= 0 && meena.permissionCount > 0)
    const work = await ok('owner', 'GET', `/managers/${meena._id}/activity`)
    assert.ok(Array.isArray(work.items))
    for (const who of ['manager', 'staff']) {
      assert.equal((await call(who, 'GET', '/managers/cards')).status, 403)
      assert.equal((await call(who, 'GET', `/managers/${meena._id}/activity`)).status, 403)
    }
  })

  it('reports who has paid, whose papers are in order and which agreements end', async () => {
    const { endingGroupFor, monthsUpTo, rentState } = await import('../src/modules/reports/summaryReportService.js')
    assert.deepEqual(monthsUpTo('2026-02', 4), ['2025-11', '2025-12', '2026-01', '2026-02'])
    assert.deepEqual([rentState({ amount: 10, paid: 10 }), rentState({ amount: 10, paid: 4, overdue: true }), rentState({ amount: 10, paid: 4 }), rentState({ amount: 10, paid: 0 })], ['PAID', 'OVERDUE', 'PARTIAL', 'UNPAID'])
    assert.deepEqual(['2026-05-31', '2026-06-30', '2026-07-20', '2026-12-01', null].map((d) => endingGroupFor(d, '2026-06-01')), ['ENDED', 'IN_30', 'IN_60', 'LATER', 'NO_DATE'])

    const report = await ok('owner', 'GET', '/reports/summary')
    const { Tenant, RentDue } = mongoose.models
    const org = (await mongoose.models.Property.findById(ids.property)).organization
    const living = await Tenant.countDocuments({ organization: org, status: { $in: ['ACTIVE', 'NOTICE_PERIOD'] } })
    assert.equal(report.documents.total, living)
    assert.equal(report.agreements.total, living)
    assert.equal(Object.values(report.documents.counts).reduce((a, b) => a + b, 0), living)
    assert.equal(Object.values(report.agreements.ending).reduce((a, b) => a + b, 0), living)
    const dues = await RentDue.find({ organization: org, billingMonth: report.month, status: { $ne: 'CANCELLED' } })
    assert.equal(report.rent.billed, dues.reduce((s, d) => s + d.amount, 0))
    assert.equal(report.rent.collected, dues.reduce((s, d) => s + d.paidAmount, 0))
    assert.equal(report.money.months.length, 6)
    assert.equal(report.rent.raised, dues.length)
    // A month with no rent points back to the latest earlier month that has some.
    const empty = await ok('owner', 'GET', '/reports/summary?month=2099-01')
    const [latest] = await RentDue.find({ organization: org, billingMonth: { $lt: '2099-01' }, status: { $ne: 'CANCELLED' } }).sort({ billingMonth: -1 }).limit(1)
    assert.deepEqual([empty.rent.raised, empty.rent.billed, empty.rent.earlierMonth], [0, 0, latest.billingMonth])
    assert.equal((await ok('owner', 'GET', '/reports/summary?month=2000-01')).rent.earlierMonth, null)
    const limited = await ok('viewer', 'GET', '/reports/summary')
    assert.deepEqual([limited.rent, limited.money], [null, null])
    assert.ok(limited.documents)
  })

  it('lists rent to collect only for those who collect it', async () => {
    const list = (await ok('owner', 'GET', '/payments/collectable')).dues
    const dues = await mongoose.models.RentDue.find({ organization: (await mongoose.models.Property.findById(ids.property)).organization, status: { $in: ['PENDING', 'PARTIAL', 'OVERDUE'] } })
    assert.equal(list.length, dues.filter((d) => d.amount > d.paidAmount).length)
    assert.ok(list.every((d) => d.name && d.balance > 0 && typeof d.waiting === 'number' && d.canVerify))
    assert.equal((await call('viewer', 'GET', '/payments/collectable')).status, 403)
    const staffList = (await ok('staff', 'GET', '/payments/collectable')).dues
    assert.ok(staffList.every((d) => d.canVerify === false))
  })
})

