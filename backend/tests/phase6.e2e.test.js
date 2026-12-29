// End-to-end HTTP tests: employee details, managers as employees, salary advances, salary entries and people who left. All people are made up.
import { after, before, describe, it } from 'node:test'
import assert from 'node:assert/strict'

const given = process.env.E2E_MONGO_URI
const uri = given && (() => { const u = new URL(given); u.pathname = `${u.pathname}_phase6`; return u.toString() })()
const OWNER = { name: 'List Test Owner', phone: '9000000701', email: 'owner@livana-phase6-e2e.test', password: 'test-password-only' }

describe('Employees, advances and salary entries', { skip: !uri && 'set E2E_MONGO_URI to run' }, () => {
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
      JWT_SECRET: 'e2e-phase6-secret', MONGODB_URI: uri, FRONTEND_URL: 'http://localhost:5173',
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
    for (const [key, phone, permissions] of [['manager', '9000000702', all], ['marker', '9000000703', ['VIEW_STAFF', 'MANAGE_STAFF', 'ADD_EXPENSES', 'VIEW_EXPENSES']], ['viewer', '9000000704', ['VIEW_STAFF']]]) {
      const user = await M.User.create({ name: key, phone, role: 'PROPERTY_MANAGER', status: 'ACTIVE', organization: org })
      await M.PropertyManagerAssignment.create({ manager: user._id, property: home, assignedBy: owner._id, status: 'ACTIVE', permissions })
      who[key] = token(user)
      if (key === 'manager') manager = String(user._id)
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

  const month = () => today().slice(0, 7)
  const monthOf = (n) => { const [y, m] = month().split('-').map(Number); return new Date(Date.UTC(y, m - 1 + n, 1)).toISOString().slice(0, 7) }
  const hire = async (extra = {}) => (await ok('owner', 'POST', '/employees', { propertyId: home, name: 'Ravi Test', designation: 'Cook', salary: 12000, joinDate: `${monthOf(-2)}-01`, ...extra })).employee
  const salary = (as, extra) => call(as, 'POST', '/expenses', { propertyId: home, category: 'SALARY', amount: 5000, paymentMethod: 'UPI', expenseDate: today(), ...extra })
  const slipOf = async (id, m = month()) => (await ok('owner', 'GET', `/payroll?month=${m}&propertyId=${home}`)).payrolls.find((p) => String(p.employee._id) === String(id))
  const get = async (id, as = 'owner') => (await ok(as, 'GET', `/employees/${id}`)).employee

  it('keeps personal details with the last 4 characters of the ID, and no pay for those who mark attendance', async () => {
    const ravi = await hire()
    const at = `/employees/${ravi._id}`
    const details = { address: '1 Test Street', dateOfBirth: '1990-05-04', familyContact: { name: 'Sita Test', phone: '9000000799', relation: 'Wife' }, idType: 'AADHAAR', idLast4: '1234', notes: 'Knows the stock' }
    assert.equal((await call('marker', 'PUT', at, { idLast4: '123412341234' })).status, 400, 'never the full number')
    assert.equal((await call('marker', 'PUT', at, { dateOfBirth: day(1) })).status, 400)
    const kept = (await ok('marker', 'PUT', at, details)).employee
    assert.deepEqual([kept.address, kept.familyContact.name, kept.idLast4], ['1 Test Street', 'Sita Test', '1234'])
    for (const key of ['salary', 'payType', 'stillToPay', 'owedAtLeaving']) assert.ok(!(key in kept), `${key} is not sent`)
    for (const pay of [{ salary: 1 }, { payType: 'DAILY' }, { joinDate: day(-5) }]) assert.equal((await call('marker', 'PUT', at, pay)).status, 403, Object.keys(pay)[0])
    assert.equal((await call('viewer', 'PUT', at, { notes: 'x' })).status, 403)
    const seen = await get(ravi._id, 'viewer')
    for (const key of ['address', 'dateOfBirth', 'familyContact', 'idLast4', 'notes', 'documents', 'salary']) assert.ok(!(key in seen), `${key} is hidden from someone who may only look`)
  })

  it('keeps the photo and papers private, one of each kind, at most 15', async () => {
    const { _id } = await hire({ name: 'Paper Test' })
    const at = `/employees/${_id}`
    assert.equal((await upload('viewer', `${at}/photo`, 'a.png', PNG, 'image/png')).status, 403)
    assert.equal((await upload('marker', `${at}/photo`, 'a.png', PNG, 'image/png')).status, 201)
    assert.deepEqual([await status('viewer', `${at}/photo`), (await fetch(`${base}/api${at}/photo`)).status], [200, 401])

    const paper = (kind) => upload('marker', `${at}/documents`, 'a.png', PNG, 'image/png', { kind })
    assert.equal((await paper('PASSBOOK')).status, 400)
    const first = (await paper('AADHAAR_FRONT')).data.employee.documents[0]
    const second = (await paper('AADHAAR_FRONT')).data.employee.documents
    assert.deepEqual([second.length, second[0]._id === first._id], [1, false], 'a new one replaces the old')
    assert.ok(!JSON.stringify(second).includes('fileId'))
    const file = `${at}/documents/${second[0]._id}`
    assert.deepEqual([await status('marker', file), await status('viewer', file), await status('owner', `${at}/documents/${first._id}`)], [200, 403, 404])
    for (let i = 0; i < 14; i++) assert.equal((await paper('OTHER')).status, 201)
    assert.equal((await paper('OTHER')).status, 409, 'at most 15')
    assert.equal((await paper('AADHAAR_FRONT')).status, 201, 'replacing still works')
    await ok('marker', 'DELETE', `${at}/documents/${(await get(_id)).documents[0]._id}`)
    assert.equal((await get(_id)).documents.length, 14)
  })

  it('leaves out of Payroll whoever has no confirmed salary, and says so', async () => {
    const unknown = await hire({ name: 'Unsure Test', salary: null })
    const made = await ok('owner', 'POST', '/payroll/generate', { month: monthOf(-1), propertyId: home })
    assert.ok(made.notConfirmed.includes('Unsure Test'))
    const list = await ok('owner', 'GET', `/payroll?month=${monthOf(-1)}&propertyId=${home}`)
    assert.ok(list.notConfirmed.some((e) => e.name === 'Unsure Test') && !list.payrolls.some((p) => p.employee.name === 'Unsure Test'))
    await ok('owner', 'PUT', `/employees/${unknown._id}`, { salary: 8000 })
    assert.ok(!(await ok('owner', 'POST', '/payroll/generate', { month: monthOf(-1), propertyId: home })).notConfirmed.includes('Unsure Test'))
  })

  it('has one record for a manager with two properties, seen at both, paid at one', async () => {
    const second = (await M.Property.findOne({ _id: { $ne: home } }))._id
    const permissions = ['VIEW_STAFF']
    await ok('owner', 'POST', `/managers/${manager}/properties`, { propertyId: second, permissions }).catch(async () => ok('owner', 'PUT', `/managers/${manager}/properties/${second}`, { permissions }))
    const mine = await M.Employee.find({ user: manager }).lean()
    assert.equal(mine.length, 1)
    assert.deepEqual([mine[0].designation, String(mine[0].property), mine[0].worksAt.map(String), mine[0].salary], ['Manager', String(home), [String(second)], null])
    await ok('owner', 'PUT', `/employees/${mine[0]._id}`, { salary: 20000 })
    for (const place of [home, second]) {
      const { employees } = await ok('owner', 'GET', `/employees?propertyId=${place}`)
      assert.equal(employees.filter((e) => String(e.user) === manager).length, 1)
    }
    await ok('owner', 'POST', '/payroll/generate', { month: month() })
    assert.equal(await M.Payroll.countDocuments({ employee: mine[0]._id, month: month() }), 1, 'the salary counts once')
    assert.equal(String((await M.Payroll.findOne({ employee: mine[0]._id })).property), String(home))
    // A manager who may only mark attendance gets no salary figure anywhere.
    const { employees } = await ok('marker', 'GET', '/employees')
    assert.ok(employees.length > 2 && employees.every((e) => !('salary' in e) && !('payType' in e)))
    for (const path of ['/payroll/advances', `/payroll?month=${month()}&propertyId=${home}`]) assert.equal((await call('marker', 'GET', path)).status, 403, path)

    await ok('owner', 'DELETE', `/managers/${manager}/properties/${second}`)
    assert.deepEqual((await M.Employee.findOne({ user: manager }).lean()).worksAt, [])
  })

  it('has a script for managers who are already there: looks first, and can run twice', async () => {
    const { execFileSync } = await import('node:child_process')
    const viewer = await M.User.findOne({ name: 'viewer' })
    const linked = await M.Employee.find({ user: { $ne: null } }).distinct('_id')
    await M.Payroll.deleteMany({ employee: { $in: linked } })
    await M.Employee.deleteMany({ _id: { $in: linked } })
    const byHand = await hire({ name: 'viewer', phone: viewer.phone })
    const run = (...args) => execFileSync('node', ['scripts/addManagersToEmployees.js', ...args], { cwd: new URL('..', import.meta.url).pathname.replaceAll('%20', ' '), env: { ...process.env, MONGODB_URI: uri }, encoding: 'utf8' })
    const before = await M.Employee.countDocuments()
    assert.match(run(), /Dry run[^]*Add 2, link 1, update 0/)
    assert.equal(await M.Employee.countDocuments(), before, 'a dry run changes nothing')
    assert.match(run('--apply'), /Add 2, link 1/)
    assert.match(run('--apply'), /Add 0, link 0, update 0, nothing to do 3/)
    assert.equal(await M.Employee.countDocuments(), before + 2)
    assert.equal(String((await M.Employee.findById(byHand._id)).user), String(viewer._id), 'the one written by hand was linked')
  })

  it('shows advances with what was taken back, and advance + salary = earned', async () => {
    const { _id } = await hire({ name: 'Advance Test', salary: 10000 })
    const last = monthOf(-1)
    await ok('owner', 'POST', '/payroll/generate', { month: last, propertyId: home })
    const give = (amount, m) => call('owner', 'POST', '/payroll/adjustments', { employeeId: _id, type: 'ADVANCE', amount, date: today(), month: m, method: 'UPI', reason: 'Family need' })
    assert.equal((await give(12000, last)).status, 201)
    let slip = await slipOf(_id, last)
    assert.deepEqual([slip.advanceRecovered, slip.netPay], [10000, 0], 'a salary not paid yet follows the advance')
    const extra = (await give(500, monthOf(0))).data.adjustment
    await ok('owner', 'POST', `/payroll/${slip._id}/pay`, { method: 'UPI', paidOn: today() })

    const page = await ok('owner', 'GET', `/payroll/advances?propertyId=${home}&month=${last}`)
    const row = page.advances.find((a) => a.employee.name === 'Advance Test')
    assert.deepEqual([row.amount, row.recoveredAmount, row.left], [12000, 10000, 2000])
    assert.equal(page.totals.given - page.totals.takenBack, page.totals.left)
    assert.equal((await call('owner', 'DELETE', `/payroll/adjustments/${row._id}`)).status, 409, 'something was taken back')
    assert.equal((await call('owner', 'POST', `/expenses/${extra.expense}/void`, { reason: 'Mistake' })).status, 409, 'an advance is removed on its own page')
    await ok('owner', 'DELETE', `/payroll/adjustments/${extra._id}`)
    assert.equal((await M.Expense.findById(extra.expense)).status, 'VOIDED')

    // What is left goes to the next month.
    await ok('owner', 'POST', '/payroll/generate', { month: month(), propertyId: home })
    slip = await slipOf(_id)
    assert.deepEqual([slip.advanceRecovered, slip.netPay], [2000, 8000])
    await ok('owner', 'POST', `/payroll/${slip._id}/pay`, { method: 'UPI', paidOn: today() })
    const spent = await M.Expense.find({ 'salaryOf.employee': _id, status: 'ACTIVE' }).lean()
    assert.equal(spent.reduce((t, e) => t + e.amount, 0), 20000, 'advance + salary = earned')

    // Cancelling the salary's expense puts it back in Payroll, with its advance.
    await ok('owner', 'POST', `/expenses/${(await slipOf(_id)).expense}/void`, { reason: 'Bank refused it' })
    slip = await slipOf(_id)
    assert.deepEqual([slip.status, slip.advanceRecovered, slip.netPay], ['DRAFT', 2000, 8000])
  })

  it('needs the employee and the month on a salary, and never pays twice', async () => {
    const { _id } = await hire({ name: 'Entry Test', salary: 9000 })
    const m = monthOf(-1)
    for (const [body, words] of [[{}, /employee/], [{ salaryEmployee: _id }, /month/], [{ salaryEmployee: _id, salaryMonth: monthOf(1) }, /has not begun.*advance/], [{ salaryEmployee: _id, salaryMonth: monthOf(-3) }, /had not joined/]]) {
      const r = await salary('owner', body)
      assert.equal(r.status, 400)
      assert.match(r.message, words)
    }
    const part = await salary('marker', { salaryEmployee: _id, salaryMonth: m, amount: 4000 })
    assert.equal(part.status, 201, part.message)
    assert.deepEqual([part.data.expense.paidTo, part.data.expense.salaryOf.month, part.data.expense.noBill], ['Entry Test', m, false])

    await ok('owner', 'POST', '/payroll/generate', { month: m, propertyId: home })
    const slip = await slipOf(_id, m)
    assert.deepEqual([slip.grossPay, slip.alreadyPaid, slip.netPay], [9000, 4000, 5000], 'what was paid in Expenses is taken off')
    const again = await salary('owner', { salaryEmployee: _id, salaryMonth: m })
    assert.equal(again.status, 409)
    assert.match(again.message, /waiting in Payroll/)
    assert.equal(String((await ok('owner', 'GET', `/expenses/salary-in-payroll?employeeId=${_id}&month=${m}`)).payroll._id), String(slip._id))

    await ok('owner', 'PUT', `/expenses/${part.data.expense._id}`, { amount: 4500 })
    assert.equal((await slipOf(_id, m)).netPay, 4500)
    const moved = (await ok('owner', 'PUT', `/expenses/${part.data.expense._id}`, { category: 'GAS' })).expense
    assert.equal(moved.salaryOf, null)
    assert.equal(moved.history.at(-1).changes.find((c) => c.field === 'salaryOf').to, null)
    assert.equal((await slipOf(_id, m)).netPay, 9000)
  })

  it('counts down what is still to pay to someone who left', async () => {
    const { _id } = await hire({ name: 'Leaver Test', salary: 6000 })
    assert.equal((await call('owner', 'PATCH', `/employees/${_id}/status`, { status: 'LEFT', leftDate: day(1) })).status, 400)
    assert.equal((await call('marker', 'PATCH', `/employees/${_id}/status`, { status: 'LEFT' })).status, 403)
    await ok('owner', 'PATCH', `/employees/${_id}/status`, { status: 'LEFT', leftDate: today(), owedAtLeaving: 6000 })
    const people = await ok('owner', 'GET', `/expenses/salary-people?propertyId=${home}`)
    assert.ok(!people.working.some((p) => p._id === _id))
    assert.equal(people.left.find((p) => p._id === _id).owed, 6000)
    const plain = await ok('marker', 'GET', `/expenses/salary-people?propertyId=${home}`)
    assert.ok(!('owed' in plain.left[0]), 'no salary figure without the right')

    const paid = (await salary('owner', { salaryEmployee: _id, salaryMonth: monthOf(-1), amount: 2500 })).data.expense
    assert.equal((await get(_id)).stillToPay, 3500)
    await ok('owner', 'POST', `/expenses/${paid._id}/void`, { reason: 'Not given' })
    assert.equal((await get(_id)).stillToPay, 6000, 'a cancelled entry is owed again')

    const old = (await ok('owner', 'POST', '/employees', { propertyId: home, name: 'Old Worker Test', designation: 'Guard', joinDate: `${monthOf(-2)}-01`, leftDate: day(-3), owedAtLeaving: 1500 })).employee
    assert.deepEqual([old.status, old.stillToPay, old.salary], ['LEFT', 1500, null])
  })
})
