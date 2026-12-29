// Reading a bank file on the device, and the rules for matching its lines. Everything here is made up.
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { dayFrom, linesFrom, readRows, refsFrom, rememberWords, summaryOf, wordsOf } from '../../frontend/src/utils/statementFile.js'
import { writeSheet } from '../src/utils/sheetFile.js'
import { covers, entryMark, lineKeys, matchLines, plainRef } from '../src/utils/statementRules.js'
import { changedFacts, FACTS, afterUpdate } from '../src/utils/moneyFacts.js'

const file = (content) => new Blob([content])
const CSV = `Account statement,,,,,,
Name,MADE UP HOSTEL,,,,,
Date,Narration,Chq./Ref.No.,Value Dt,Withdrawal Amt.,Deposit Amt.,Closing Balance
01/11/26,"UPI-RAVI TEST-9876543210@ybl-HDFC0000001-512345678901-RENT",0000512345678901,01/11/26,,"5,000.00","6,000.00"
02/11/26,"POS SHOP, MAIN ROAD",0000000000000000,02/11/26,250.50,,"5,749.50"
,,,,,,
Total,,,,250.50,"5,000.00",`

describe('reading a statement', () => {
  it('reads days as Indian banks write them', () => {
    for (const text of ['05/12/26', '05-12-2026', '5 Dec 2026', '05-Dec-26', '2026-12-05', '05/12/2026 10:15', 46361]) assert.equal(dayFrom(text), '2026-12-05', String(text))
    for (const text of ['31/02/2026', 'Total', '', null, 12]) assert.equal(dayFrom(text), null)
  })
  it('reads a CSV with both columns, and nothing else than money lines', async () => {
    const lines = linesFrom(await readRows(file(CSV)))
    assert.deepEqual(lines.map(({ words, ...l }) => l), [
      { day: '2026-11-01', amount: 5000, out: false, refs: ['512345678901'] }, { day: '2026-11-02', amount: 250.5, out: true, refs: [] },
    ])
    assert.deepEqual(summaryOf(lines), { from: '2026-11-01', to: '2026-11-02', count: 2, moneyIn: 5000, moneyOut: 250.5 })
  })
  it('reads an Excel file, a web-page .xls and one amount with Dr or Cr', async () => {
    const rows = [['Txn Date', 'Description', 'Ref No', 'Amount', 'Dr/Cr'], ['05 Dec 2026', 'NEFT IN', 'N123456789', '1,200.00', 'CR'], ['06 Dec 2026', 'Bank charge', '', 59, 'DR']]
    const want = [['2026-12-05', 1200, false, ['N123456789']], ['2026-12-06', 59, true, []]]
    const plain = (lines) => lines.map((l) => [l.day, l.amount, l.out, l.refs])
    assert.deepEqual(plain(linesFrom(await readRows(file(writeSheet([{ name: 'S', widths: [10, 10, 10, 10, 10], rows, numbers: true }]))))), want)
    assert.deepEqual(plain(linesFrom(await readRows(file(`<html><table>${rows.map((r) => `<tr>${r.map((c) => `<td>${c}</td>`).join('')}</tr>`).join('')}</table></html>`)))), want)
    assert.deepEqual(plain(linesFrom([['Date', 'Remarks', 'Amount'], ['05/12/2026', 'In', '1,200.00 Cr'], ['06/12/2026', 'Out', '59.00 Dr']])), [['2026-12-05', 1200, false, []], ['2026-12-06', 59, true, []]])
  })
  it('says clearly what is wrong with a file', async () => {
    await assert.rejects(readRows(file(new Uint8Array([0xd0, 0xcf, 0x11, 0xe0]))), /old Excel file/)
    await assert.rejects(readRows(file('%PDF-1.7')), /PDF/)
    assert.throws(() => linesFrom([['a', 'b'], ['1', '2']]), /headings/)
    const many = Array.from({ length: 1001 }, () => ['05/12/2026', 'x', '1', ''])
    assert.throws(() => linesFrom([['Date', 'Narration', 'Debit', 'Credit'], ...many]), /1,001 lines/)
  })
  it('never takes a mobile number, a branch code or an account number for a transaction number', () => {
    assert.deepEqual(refsFrom('', 'UPI/512345678901/9876543210@okaxis/919876543210/SBIN0001234/A/C 123456789012/XXXXXX778899'), ['512345678901'])
    assert.deepEqual(refsFrom('00001234', 'x'), [])
  })
  it('keeps the words of the bank on this device only', () => {
    const line = { day: '2026-12-05', amount: 5, out: true, refs: [], words: 'TEA SHOP' }
    rememberWords('acc', [line, { ...line, words: 'SECOND' }])
    const [a, b] = lineKeys([line, line])
    assert.deepEqual([wordsOf(`acc|${a}`), wordsOf(`acc|${b}`), wordsOf('acc|x')], ['TEA SHOP', 'SECOND', null])
  })
})

describe('matching rules', () => {
  const entry = (key, amount, day, ref, extra = {}) => ({ key, amount, day, ref, out: true, method: 'UPI', ...extra })
  const line = (_id, amount, day, refs = [], extra = {}) => ({ _id, amount, day, refs, out: true, ...extra })
  it('writes transaction numbers in one form', () => {
    assert.deepEqual(['000512-345 678901', 'abc 123456', '12345', null].map(plainRef), ['512345678901', 'ABC123456', '', ''])
  })
  it('gives an entry to the line whose amount agrees, once', () => {
    const { answers, unclaimed } = matchLines([line('a', 90, '2026-12-01', ['777777777701']), line('b', 100, '2026-12-02', ['777777777701'])], [entry('e:1', 100, '2026-12-01', '777777777701')])
    assert.deepEqual([answers.get('b').state, answers.get('a').state, unclaimed.length], ['MATCHED', 'MISSING', 0])
  })
  it('wants a short number to be within 10 days, a long one not', () => {
    const state = (ref, day) => matchLines([line('a', 100, '2026-12-20', [ref])], [entry('e:1', 100, day, ref)]).answers.get('a').state
    assert.deepEqual([state('123456', '2026-12-10'), state('123456', '2026-12-09'), state('123456789012', '2026-11-01')], ['MATCHED', 'MISSING', 'MATCHED'])
  })
  it('never matches money in with money out', () => {
    assert.equal(matchLines([line('a', 100, '2026-12-01', ['777777777701'], { out: false })], [entry('e:1', 100, '2026-12-01', '777777777701')]).answers.get('a').state, 'MISSING')
  })
  it('opens a line again when a chosen entry changed', () => {
    const e = entry('e:1', 100, '2026-12-01')
    const chosen = line('a', 100, '2026-12-01', [], { entries: [{ key: 'e:1', mark: entryMark(e) }] })
    assert.equal(matchLines([chosen], [e]).answers.get('a').state, 'MATCHED')
    assert.equal(matchLines([chosen], [{ ...e, amount: 101 }]).answers.get('a').reopened, true)
    assert.equal(matchLines([chosen], []).answers.get('a').state, 'MISSING')
  })
  it('knows which days a statement covers', () => {
    assert.deepEqual(['2026-12-01', '2026-12-10', '2026-12-11'].map((d) => covers([{ from: '2026-12-01', to: '2026-12-10' }], d)), [true, true, false])
  })
})

describe('what an entry says about money', () => {
  const expense = { property: 'p', status: 'ACTIVE', amount: 100, paymentMethod: 'CASH', expenseDate: new Date('2026-12-05T00:00:00Z'), category: 'MILK' }
  it('notices the amount, the day and a cancelled entry, and not a check or a photo', () => {
    const changed = (update) => changedFacts(FACTS.Expense(expense), FACTS.Expense(afterUpdate(expense, update))).map((f) => f.day)
    assert.deepEqual(changed({ $set: { check: { of: 'x' } }, $push: { bills: {} } }), [])
    assert.deepEqual(changed({ $inc: { amount: 1 } }), ['2026-12-05', '2026-12-05'])
    assert.deepEqual(changed({ $set: { expenseDate: new Date('2027-01-02T00:00:00Z') } }), ['2026-12-05', '2027-01-02'])
    assert.deepEqual(changed({ status: 'VOIDED' }), ['2026-12-05'])
    assert.throws(() => afterUpdate(expense, { $mul: { amount: 2 } }), /cannot be changed/)
    assert.throws(() => afterUpdate(expense, [{ $set: { amount: 2 } }]), /pipeline/)
  })
  it('counts a booking token as rent on the day of the move-in', () => {
    const [f] = FACTS.Payment({ property: 'p', status: 'VERIFIED', amount: 1, notes: 'Booking token', paymentDate: new Date('2026-11-28T00:00:00Z'), createdAt: new Date('2026-12-05T05:00:00Z') })
    assert.equal(f.day, '2026-12-05')
  })
})
