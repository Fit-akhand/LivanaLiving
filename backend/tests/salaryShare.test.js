// The WhatsApp message for a paid slip and the two CSV files. All names and numbers are made up.
import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import { toCsv } from '../../frontend/src/utils/csv.js'
import { paidLine, registerColumns, registerRow, registerRows, SALARY_COLUMNS, salaryMessage, salaryRows, whatsappLink, whatsappNumber } from '../../frontend/src/utils/salaryShare.js'

const slip = (extra = {}) => ({
  employee: { name: 'Asha Rao', phone: '9000000111' }, property: { name: 'Test House' }, month: '2026-12', payType: 'MONTHLY',
  payableDays: 27, daysInMonth: 30, grossPay: 16200, bonus: 500, deductions: 200, advanceRecovered: 3000, netPay: 13500,
  status: 'PAID', paidOn: '2026-11-28', paymentMethod: 'CASH', reference: null, presentDays: 27, halfDays: 0, absentDays: 3, paidLeaves: 0, ...extra,
})

describe('salary on WhatsApp', () => {
  it('puts 91 in front of a 10 digit number, and has none when there is no number', () => {
    assert.equal(whatsappNumber('90000 00111'), '919000000111')
    assert.equal(whatsappNumber('+91 90000 00111'), '919000000111')
    assert.equal(whatsappNumber(''), null)
    assert.equal(whatsappNumber(null), null)
    assert.ok(whatsappLink(slip()).startsWith('https://wa.me/919000000111?text='))
    assert.ok(whatsappLink(slip({ employee: { name: 'Asha Rao', phone: null } })).startsWith('https://wa.me/?text='))
  })

  it('writes one line each and leaves out lines that are zero', () => {
    assert.equal(salaryMessage(slip()), [
      'Hi Asha Rao, your salary for December 2026 at Test House:', 'Earned (27 of 30 days): ₹16,200', 'Bonus: ₹500', 'Deductions: − ₹200',
      'Advance taken back: − ₹3,000', 'Net pay: ₹13,500', 'Paid on 28/11/2026 by cash.',
    ].join('\n'))
    const plain = salaryMessage(slip({ bonus: 0, deductions: 0, advanceRecovered: 0, payType: 'DAILY', payableDays: 22, paymentMethod: 'BANK_TRANSFER', reference: 'R1' }))
    assert.ok(plain.includes('Earned (22 days): ₹16,200'))
    assert.ok(!/Bonus|Deductions|Advance/.test(plain))
    assert.ok(plain.endsWith('Paid on 28/11/2026 by bank transfer (ref R1).'))
    assert.equal(paidLine(slip({ paymentMethod: 'UPI' })), 'Paid on 28/11/2026 by UPI.')
  })
})

describe('salary CSV', () => {
  it('has one row per employee with the listed columns', () => {
    const csv = toCsv(SALARY_COLUMNS, salaryRows([slip({ reference: 'R1', paymentMethod: 'BANK_TRANSFER' }), slip({ status: 'DRAFT', paidOn: null })])).split('\r\n')
    assert.equal(csv[0], '"Employee","Role","Property","Days paid","Days in month","Present","Half days","Absent","Paid leave","Earned (₹)","Bonus (₹)","Deductions (₹)","Advance taken back (₹)","Already paid (₹)","Net pay (₹)","Status","Paid on","Paid by","Reference"')
    assert.ok(csv[1].endsWith('"Paid","28/11/2026","Bank transfer","R1"'))
    assert.ok(csv[2].endsWith('"To pay","","",""'))
  })
})

describe('attendance register CSV', () => {
  // 2026-11 has 30 days; 2026-11-01 is a Sunday.
  const register = { month: '2026-11', first: '2026-11-01', last: '2026-11-30', today: '2026-11-20' }
  const row = { name: '=Evil', designation: 'Cook', propertyName: 'Test House', joinDate: '2026-11-05', leftDate: null, weeklyOff: 0, marks: { '2026-11-06': 'PRESENT', '2026-11-09': 'HALF_DAY', '2026-11-10': 'ABSENT', '2026-11-11': 'PAID_LEAVE' } }

  it('marks each day and counts them the way the salary does', () => {
    const r = registerRow(row, register)
    assert.equal(r['04'], '', 'before joining')
    assert.equal(r['06'], 'P')
    assert.equal(r['07'], '—', 'worked, not marked')
    assert.equal(r['08'], 'W', 'unmarked weekly off')
    assert.equal(r['09'], 'H')
    assert.equal(r['10'], 'A')
    assert.equal(r['11'], 'L')
    assert.equal(r['25'], '', 'a day still to come')
    // Days 5 to 20 are worked (16 days): 4 marked, 2 Sundays (8th, 15th) are weekly off, and the other 10 are not marked.
    assert.deepEqual([r.present, r.half, r.absent, r.leave, r.off, r.none], [1, 1, 1, 1, 2, 10])
    assert.equal(r.present + r.half + r.absent + r.leave + r.off + r.none, 16)
  })

  it('stops at the day someone left, and is safe against formulas', () => {
    const left = registerRow({ ...row, leftDate: '2026-11-12' }, register)
    assert.equal(left['12'], '—')
    assert.equal(left['13'], '')
    const columns = registerColumns(register.last)
    assert.equal(columns.length, 3 + 30 + 6)
    const csv = toCsv(columns, registerRows({ ...register, rows: [row] })).split('\r\n')
    assert.ok(csv[1].startsWith(`"'=Evil","Cook","Test House"`))
    assert.ok(csv[1].includes('"—"') && !csv[1].includes('"-"'))
  })
})
