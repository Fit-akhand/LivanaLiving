// End-to-end HTTP tests for employees, attendance and salaries run by a manager the owner allows.
// All names, numbers and addresses are made up.
import { after, before, describe, it } from 'node:test'
import assert from 'node:assert/strict'

const given = process.env.E2E_MONGO_URI
const uri = given && (() => { const u = new URL(given); u.pathname = `${u.pathname}_employees`; return u.toString() })()
const OWNER = { name: 'Payroll Test Owner', phone: '9000000801', email: 'owner@livana-employees-e2e.test', password: 'test-password-only' }

describe('Employees, attendance and salaries', { skip: !uri && 'set E2E_MONGO_URI to run' }, () => {
  let server, base, mongoose, db
  const who = {}
  const ids = {}
  const originals = {}
  let today, addDays

  const call = async (as, method, path, body) => {
    const response = await fetch(`${base}/api${path}`, {
      method,
      headers: { ...(who[as] ? { cookie: `livana_token=${who[as]}` } : {}), ...(body ? { 'content-type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    })
    return { status: response.status, ...(await response.json().catch(() => ({}))) }
  }
  const ok = async (as, method, path, body) => {
    const result = await call(as, method, path, body)
    assert.ok(result.status < 300, `${method} ${path} -> ${result.status} ${result.message}`)
    return result.data
  }

  before(async () => {
    assert.match(new URL(uri).pathname, /e2e/, 'The test database name must contain "e2e".')
    Object.assign(process.env, {
      JWT_SECRET: 'e2e-employees-secret', MONGODB_URI: uri, FRONTEND_URL: 'http://localhost:5173',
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

    const setup = await import('../src/setup/livanaSetup.js')
    const data = await import('../src/setup/livanaProperties.js')
    const { generateAccessToken } = await import('../src/utils/token.js')
    const User = (await import('../src/models/User.js')).default
    await setup.setupLivana({ owner: OWNER, properties: data.PROPERTIES, sharing: data.SHARING })
    const owner = await User.findOne({ role: 'BUSINESS_OWNER' })
    who.owner = generateAccessToken(owner)
    const [home, other] = await db.collection('properties').find().sort({ name: 1 }).toArray()
    ids.home = String(home._id)
    ids.homeName = home.name
    ids.other = String(other._id)

    const manager = await User.create({ name: 'Payroll Manager', phone: '9000000802', role: 'PROPERTY_MANAGER', status: 'ACTIVE', organization: home.organization })
    ids.assignment = (await db.collection('propertymanagerassignments').insertOne({ manager: manager._id, property: home._id, assignedBy: owner._id, status: 'ACTIVE', permissions: ['VIEW_STAFF', 'MANAGE_STAFF', 'MANAGE_PAYROLL', 'VIEW_EXPENSES'], createdAt: new Date(), updatedAt: new Date() })).insertedId
    who.manager = generateAccessToken(manager)

    // Someone at the other property who joined a few days ago, for the attendance checks.
    ids.late = String((await db.collection('employees').insertOne({ organization: home.organization, property: other._id, name: 'Late Joiner', designation: 'Guard', payType: 'MONTHLY', salary: 9000, joinDate: addDays(today, -3), status: 'ACTIVE', createdAt: new Date(), updatedAt: new Date() })).insertedId)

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

  it('lists everyone on one attendance sheet and refuses days they did not work', async () => {
    const { sheet } = await ok('owner', 'GET', `/attendance?date=${today}`)
    const late = sheet.find((row) => String(row.employeeId) === ids.late)
    assert.ok(late, 'no property chosen lists every employee')
    assert.ok(late.propertyName, 'with their property name')

    const future = await call('owner', 'PUT', '/attendance', { date: addDays(today, 1), entries: [{ employeeId: ids.late, status: 'PRESENT' }] })
    assert.deepEqual([future.status, future.message], [400, 'Attendance cannot be marked for a day that has not come yet.'])
    const early = await call('owner', 'PUT', '/attendance', { date: addDays(today, -10), entries: [{ employeeId: ids.late, status: 'PRESENT' }] })
    assert.deepEqual([early.status, early.message], [400, 'Late Joiner did not work here on that day.'])
    assert.equal((await call('owner', 'PUT', '/attendance', { date: today, entries: [{ employeeId: ids.late, status: 'PRESENT' }] })).status, 200)
    assert.equal((await call('manager', 'PUT', '/attendance', { date: today, entries: [{ employeeId: ids.late, status: 'PRESENT' }] })).status, 403, 'checked against their own property')
  })

  it('lets a manager with the permission hire, give an advance, add a bonus and pay the salary', async () => {
    const month = today.slice(0, 7)
    const { employee } = await ok('manager', 'POST', '/employees', { propertyId: ids.home, name: 'Ravi Cook', designation: 'Cook', payType: 'MONTHLY', salary: 12000, joinDate: `${month}-01` })
    ids.ravi = employee._id

    assert.equal((await call('manager', 'POST', '/payroll/adjustments', { employeeId: ids.ravi, type: 'ADVANCE', amount: 4000, date: addDays(today, 1), method: 'UPI' })).status, 400, 'no advance dated after today')
    await ok('manager', 'POST', '/payroll/adjustments', { employeeId: ids.ravi, type: 'ADVANCE', amount: 4000, date: today, method: 'UPI', reason: 'Family need' })
    const advance = await db.collection('expenses').findOne({ paidTo: 'Ravi Cook', category: 'SALARY' })
    assert.deepEqual([advance.amount, advance.paymentMethod, advance.status], [4000, 'UPI', 'ACTIVE'], 'the advance is a Salary expense at once')
    await ok('manager', 'POST', '/payroll/adjustments', { employeeId: ids.ravi, type: 'BONUS', amount: 500, date: today, reason: 'Festival' })

    await ok('manager', 'POST', '/payroll/generate', { month, propertyId: ids.home })
    const { payrolls } = await ok('manager', 'GET', `/payroll?month=${month}&propertyId=${ids.home}`)
    const slip = payrolls.find((p) => String(p.employee._id) === String(ids.ravi))
    assert.equal(slip.advanceRecovered, 4000)
    assert.equal((await call('manager', 'POST', `/payroll/${slip._id}/pay`, { method: 'CASH', paidOn: today })).status, 400, 'cash needs the person who spent it')
    const spentBy = (await ok('manager', 'GET', `/expenses/payers?propertyId=${ids.home}`)).people.find((p) => p.kind === 'MANAGER').id
    await ok('manager', 'POST', `/payroll/${slip._id}/pay`, { method: 'CASH', paidOn: today, spentBy })

    const spent = await db.collection('expenses').find({ paidTo: 'Ravi Cook', category: 'SALARY', status: 'ACTIVE' }).toArray()
    assert.equal(spent.reduce((s, e) => s + e.amount, 0), Math.round(slip.grossPay + slip.bonus - slip.deductions), 'advance + salary paid = what was earned')

    const late = await call('manager', 'POST', '/payroll/adjustments', { employeeId: ids.ravi, type: 'BONUS', amount: 100, date: today })
    assert.equal(late.status, 409, 'a paid month takes no more bonus')

    const { changes } = await ok('owner', 'GET', '/change-log?area=SALARY')
    const lines = changes.map((c) => c.action)
    const dmy = (d) => `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}`
    assert.ok(lines.includes(`Added Ravi Cook (Cook) at ${ids.homeName}, ₹12,000 a month, from ${dmy(`${month}-01`)}.`), lines.join('\n'))
    assert.ok(lines.includes('Advance given to Ravi Cook: ₹4,000 (Family need).'))
    assert.ok(lines.some((l) => l.startsWith('Bonus for Ravi Cook: ₹500')))
    assert.ok(lines.some((l) => l.startsWith("Paid Ravi Cook's") && l.endsWith('after taking back ₹4,000 advance.')))
  })

  it('gives a month register that matches the salary slip, and refuses a bad month', async () => {
    const { previousMonth } = await import('../src/modules/reports/reportRules.js')
    const last = previousMonth(today.slice(0, 7))
    const day = (n) => `${last}-${String(n).padStart(2, '0')}`
    assert.equal((await call('manager', 'GET', '/attendance/register?month=2026-13')).status, 400)

    const before = (await ok('manager', 'GET', `/payroll/due?propertyId=${ids.home}`)).due
    assert.equal(before.month, last)
    const { employee } = await ok('manager', 'POST', '/employees', { propertyId: ids.home, name: 'Meena Cleaner', designation: 'Cleaner', payType: 'MONTHLY', salary: 9000, joinDate: day(10), weeklyOff: 0 })
    const after = (await ok('manager', 'GET', `/payroll/due?propertyId=${ids.home}`)).due
    assert.equal(after.notCalculated, before.notCalculated + 1, 'joined last month, no salary worked out yet')

    const marks = [[12, 'PRESENT'], [13, 'HALF_DAY'], [14, 'ABSENT'], [15, 'PAID_LEAVE']]
    for (const [n, status] of marks) await ok('manager', 'PUT', '/attendance', { propertyId: ids.home, date: day(n), entries: [{ employeeId: employee._id, status }] })

    const register = await ok('manager', 'GET', `/attendance/register?month=${last}&propertyId=${ids.home}`)
    assert.deepEqual([register.month, register.first, register.today], [last, `${last}-01`, today])
    assert.match(register.last, new RegExp(`^${last}-(28|29|30|31)$`))
    const row = register.rows.find((r) => r.name === 'Meena Cleaner')
    assert.equal(row.marks[day(13)], 'HALF_DAY')
    assert.equal(row.propertyName, ids.homeName)
    assert.deepEqual([row.designation, row.joinDate, row.leftDate, row.weeklyOff], ['Cleaner', day(10), null, 0])

    // The register's days, counted the way the salary counts them.
    const count = { PRESENT: 0, HALF_DAY: 0, ABSENT: 0, PAID_LEAVE: 0, WEEKLY_OFF: 0, none: 0 }
    for (let n = 1; n <= Number(register.last.slice(8)); n++) {
      if (day(n) < row.joinDate) continue
      const status = row.marks[day(n)] || (new Date(`${day(n)}T00:00:00`).getDay() === row.weeklyOff ? 'WEEKLY_OFF' : 'none')
      count[status]++
    }
    await ok('manager', 'POST', '/payroll/generate', { month: last, propertyId: ids.home })
    const { payrolls } = await ok('manager', 'GET', `/payroll?month=${last}&propertyId=${ids.home}`)
    const slip = payrolls.find((p) => String(p.employee._id) === String(employee._id))
    assert.deepEqual([count.PRESENT + count.none, count.HALF_DAY, count.ABSENT, count.PAID_LEAVE, count.WEEKLY_OFF], [slip.presentDays, slip.halfDays, slip.absentDays, slip.paidLeaves, slip.weeklyOffs], 'register totals = salary slip')

    const due = (await ok('manager', 'GET', `/payroll/due?propertyId=${ids.home}`)).due
    assert.equal(due.notCalculated, 0)
    assert.ok(due.toPay >= 1 && due.toPayAmount >= Math.round(slip.netPay))
    // Someone who is not allowed to run salaries at the other property gets null there.
    assert.equal((await ok('manager', 'GET', `/payroll/due?propertyId=${ids.other}`)).due, null)
  })

  it('sends a manager exactly the permissions of their active assignments', async () => {
    const { user } = await ok('manager', 'GET', '/auth/me')
    assert.deepEqual(user.permissions, ['MANAGE_PAYROLL', 'MANAGE_STAFF', 'VIEW_EXPENSES', 'VIEW_STAFF'])
    assert.equal((await ok('owner', 'GET', '/auth/me')).user.permissions, null, 'the owner may do everything')
    await db.collection('propertymanagerassignments').updateOne({ _id: ids.assignment }, { $set: { status: 'REMOVED' } })
    assert.deepEqual((await ok('manager', 'GET', '/auth/me')).user.permissions, [], 'no active assignment, nothing allowed')
    await db.collection('propertymanagerassignments').updateOne({ _id: ids.assignment }, { $set: { status: 'ACTIVE' } })
  })

  it('refuses salaries and hides salary figures once the permission is taken away', async () => {
    await db.collection('propertymanagerassignments').updateOne({ _id: ids.assignment }, { $set: { permissions: ['VIEW_STAFF', 'MANAGE_STAFF'] } })
    const refused = await call('manager', 'POST', '/payroll/adjustments', { employeeId: ids.ravi, type: 'ADVANCE', amount: 1000, date: today, method: 'CASH' })
    assert.deepEqual([refused.status, refused.message], [403, 'You are not allowed to handle salaries for this property. Ask the owner.'])
    assert.equal((await call('manager', 'GET', `/payroll?month=${today.slice(0, 7)}&propertyId=${ids.home}`)).status, 403)
    assert.equal((await ok('manager', 'GET', '/payroll/due')).due, null, 'no permission: null, not an error')
    const { employees } = await ok('manager', 'GET', `/employees?propertyId=${ids.home}`)
    assert.ok(employees.length)
    for (const e of employees) assert.equal('salary' in e, false, 'no salary figure')
    const { employees: all } = await ok('owner', 'GET', `/employees?propertyId=${ids.home}`)
    assert.ok(all.every((e) => 'salary' in e), 'the owner sees everything')
  })
})
