// Pure rules for rent paid early and for adding up expenses. All figures are made up.
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { balanceOf, planAdvance, rentMethodFor } from '../src/utils/advanceRules.js'
import { breakdown, expenseChanges } from '../src/utils/expenseSummary.js'
import { dueStatusFor, MONTH_PATTERN } from '../src/utils/dueState.js'
import { phoneForms } from '../src/services/authService.js'
import { isQrDataUrl, qrOf, QR_MAX_BYTES } from '../src/utils/bankRules.js'

const due = (_id, dueDate, amount, paidAmount = 0) => ({ _id, dueDate, amount, paidAmount })

describe('using an advance for rent', () => {
  const advances = [{ id: 'first', amount: 8000, used: 1000, returned: 1000 }, { id: 'second', amount: 10000 }]

  it('counts only what is left', () => {
    assert.equal(balanceOf(advances[0]), 6000)
  })

  it('pays the oldest rent from the oldest advance, and no more than is owed', () => {
    const plan = planAdvance(advances, [due('feb', '2031-02-05', 9000), due('jan', '2031-01-05', 9000, 4000)])
    assert.deepEqual(plan.map((p) => [p.due._id, p.advance.id, p.amount]), [['jan', 'first', 5000], ['feb', 'first', 1000], ['feb', 'second', 8000]])
  })

  it('leaves money the resident says is already paid, and keeps the rest', () => {
    const plan = planAdvance(advances, [due('jan', '2031-01-05', 9000)], new Map([['jan', 7000]]))
    assert.deepEqual(plan.map((p) => p.amount), [2000])
  })

  it('does nothing without money or rent', () => {
    assert.deepEqual(planAdvance([{ amount: 500, used: 500 }], [due('jan', '2031-01-05', 9000)]), [])
    assert.deepEqual(planAdvance(advances, []), [])
  })

  it('records a bank transfer as an online rent payment', () => {
    assert.deepEqual(['CASH', 'UPI', 'BANK_TRANSFER', 'OTHER'].map(rentMethodFor), ['CASH', 'UPI', 'ONLINE', 'CASH'])
  })
})

describe('where the money went', () => {
  const a = { _id: 'a', name: 'House A' }
  const sunil = { _id: 's', name: 'Sunil', role: 'STAFF' }
  const rows = [
    { amount: 100, category: 'FOOD', property: a, recordedBy: sunil, paidTo: 'Kirana Store' },
    { amount: 50, category: 'FOOD', property: a, recordedBy: sunil, paidTo: 'kirana  store' },
    { amount: 400, category: 'WATER', property: { _id: 'b', name: 'House B' }, recordedBy: null, paidTo: '' },
  ]

  it('adds up by property, payee and person, biggest first', () => {
    const { byProperty, byPaidTo, byPerson } = breakdown(rows)
    assert.deepEqual(byProperty.map((r) => [r.name, r.total, r.count]), [['House B', 400, 1], ['House A', 150, 2]])
    assert.deepEqual(byProperty[1].categories.map((c) => [c.category, c.total]), [['FOOD', 150]])
    assert.deepEqual(byPaidTo.map((r) => [r.name, r.total]), [[null, 400], ['Kirana Store', 150]])
    assert.deepEqual(byPerson.map((r) => [r.name, r.total]), [['Removed account', 400], ['Sunil', 150]])
  })

  it('remembers only real changes', () => {
    const current = { amount: 100, description: null, paidTo: 'Store', expenseDate: new Date('2031-01-05') }
    const fields = ['amount', 'description', 'paidTo', 'expenseDate']
    assert.deepEqual(expenseChanges(current, { amount: 100, description: '', paidTo: 'Store', expenseDate: new Date('2031-01-05') }, fields), [])
    assert.deepEqual(expenseChanges(current, { paidTo: '', expenseDate: new Date('2031-01-06') }, fields).map((c) => [c.field, c.from, c.to]), [['paidTo', 'Store', null], ['expenseDate', '2031-01-05', '2031-01-06']])
  })
})

describe('advance for a chosen month', () => {
  const due = (_id, billingMonth, amount = 10000) => ({ _id, billingMonth, dueDate: `${billingMonth}-05`, amount, paidAmount: 0 })

  it('never pays a month older than the one it was taken for', () => {
    const plan = planAdvance([{ id: 'a', amount: 25000, forMonth: '2031-09' }], [due('aug', '2031-08'), due('sep', '2031-09'), due('oct', '2031-10')])
    assert.deepEqual(plan.map((p) => [p.due._id, p.amount]), [['sep', 10000], ['oct', 10000]])
  })

  it('lets an older advance pay a month that a later one may not', () => {
    const plan = planAdvance([{ id: 'late', amount: 10000, forMonth: '2031-10' }, { id: 'early', amount: 10000, forMonth: '2031-08' }], [due('aug', '2031-08')])
    assert.deepEqual(plan.map((p) => [p.advance.id, p.due._id]), [['early', 'aug']])
  })
})

describe('small rules', () => {
  it('works out a bill’s state', () => {
    assert.deepEqual([
      dueStatusFor({ amount: 100, paidAmount: 100, dueDate: '2020-01-01' }),
      dueStatusFor({ amount: 100, paidAmount: 40, dueDate: '2020-01-01' }),
      dueStatusFor({ amount: 100, paidAmount: 0, dueDate: '2020-01-01' }),
      dueStatusFor({ amount: 100, paidAmount: 0, dueDate: '2999-01-01' }),
    ], ['PAID', 'PARTIAL', 'OVERDUE', 'PENDING'])
  })

  it('accepts only real months', () => {
    assert.deepEqual(['2026-01', '2026-12', '2026-13', '2026-00', '2026-1', '26-01', ''].map((m) => MONTH_PATTERN.test(m)), [true, true, false, false, false, false, false])
  })

  it('reads a phone number in any common form', () => {
    for (const form of ['9876543210', '+91 98765 43210', '919876543210', '09876543210', '98765-43210']) assert.ok(phoneForms(form).includes('9876543210'), form)
    assert.deepEqual(phoneForms('Owner@Shop.test'), ['Owner@Shop.test'])
    assert.deepEqual(phoneForms('12345'), ['12345'])
  })

  it('accepts only a small real picture as a QR', () => {
    const png = Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), Buffer.alloc(20)])
    const url = (type, bytes) => `data:${type};base64,${bytes.toString('base64')}`
    assert.equal(isQrDataUrl(url('image/png', png)), true)
    assert.equal(isQrDataUrl(url('image/jpeg', png)), false, 'the bytes must match the type')
    assert.equal(isQrDataUrl(url('image/png', Buffer.concat([png, Buffer.alloc(QR_MAX_BYTES)]))), false, 'too large')
    assert.equal(isQrDataUrl(url('text/html', png)), false)
    assert.equal(isQrDataUrl('https://example.test/qr.png'), false)
    assert.equal(qrOf({ qrImageData: 'data', qrImageUrl: 'link' }), 'data')
    assert.equal(qrOf({ qrImageUrl: 'link' }), 'link')
  })
})
