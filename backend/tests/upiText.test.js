import { describe, it } from 'node:test'
import assert from 'node:assert/strict'

import { parseUpiText } from '../../frontend/src/utils/upiText.js'

describe('reading a payment screenshot', () => {
  it('reads a Google Pay style screen', () => {
    const r = parseUpiText('To Livana Living\n₹9,000\nCompleted\n26 Nov 2026, 7:12 pm\nUPI transaction ID\n433112345678\nTo: test.only@okaxis\n+91 90000 22233')
    assert.deepEqual([r.amount, r.utr, r.amountSure, r.utrSure, r.looksUnpaid], [9000, '433112345678', true, true, false])
  })

  it('reads a PhonePe style screen and ignores its own transaction code', () => {
    const r = parseUpiText('Transaction Successful\nPaid to\nHostel ₹ 2,500\nTransaction ID\nT2611261912345678901234\nUTR: 612233445566')
    assert.deepEqual([r.amount, r.utr], [2500, '612233445566'])
  })

  it('reads grouped digits after a Paytm style label', () => {
    const r = parseUpiText('Paid Successfully\nRs.1500\nUPI Ref No: 4331 9876 5432')
    assert.deepEqual([r.amount, r.utr], [1500, '433198765432'])
  })

  it('marks values it is unsure about', () => {
    const r = parseUpiText('Payment done\n29,000\n612233445566', { expected: 9000 })
    assert.deepEqual([r.amount, r.amountSure, r.utr, r.utrSure], [9000, false, '612233445566', false])
  })

  it('does not take a phone number or one of several numbers as the UTR', () => {
    assert.equal(parseUpiText('Paid to 919000022233\n₹100').utr, null)
    assert.equal(parseUpiText('111122223333\n444455556666').utr, null)
  })

  it('warns about payments that did not go through', () => {
    assert.equal(parseUpiText('Payment failed\n₹500').looksUnpaid, true)
    assert.equal(parseUpiText('Processing\n₹500').looksUnpaid, true)
  })

  it('returns nothing for unrelated text', () => {
    const r = parseUpiText('hello world')
    assert.deepEqual([r.amount, r.utr], [null, null])
  })
})
