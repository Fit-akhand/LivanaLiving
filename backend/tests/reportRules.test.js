// The plain rules behind the Reports screen: months, rent states, how late rent is, agreement endings.
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { daysBetween, endingGroupFor, lateGroupFor, monthsUpTo, previousMonth, rentState } from '../src/modules/reports/reportRules.js'

describe('Report rules', () => {
  it('lists months oldest first, across a new year', () => {
    assert.deepEqual(monthsUpTo('2026-02', 4), ['2025-11', '2025-12', '2026-01', '2026-02'])
    assert.equal(monthsUpTo('2026-12').length, 6)
    assert.equal(previousMonth('2026-01'), '2025-12')
    assert.equal(previousMonth('2026-12'), '2026-11')
  })

  it('works out a rent state', () => {
    assert.deepEqual(
      [rentState({ amount: 10, paid: 10 }), rentState({ amount: 10, paid: 4, overdue: true }), rentState({ amount: 10, paid: 4 }), rentState({ amount: 10, paid: 0 }), rentState({ amount: 10, paid: 0, overdue: true })],
      ['PAID', 'OVERDUE', 'PARTIAL', 'UNPAID', 'OVERDUE']
    )
  })

  it('groups late rent into 1–7 days, 8–30 days and more than 30 days', () => {
    assert.deepEqual([0, -3, 1, 7, 8, 30, 31, 400].map(lateGroupFor), [null, null, 'LATE_7', 'LATE_7', 'LATE_30', 'LATE_30', 'LATE_MORE', 'LATE_MORE'])
    assert.equal(daysBetween('2026-11-28', '2026-12-05'), 7)
    assert.equal(daysBetween('2026-12-05', '2026-12-05'), 0)
  })

  it('groups agreements by when they end', () => {
    assert.deepEqual(['2026-05-31', '2026-06-30', '2026-07-20', '2026-12-01', null].map((d) => endingGroupFor(d, '2026-06-01')), ['ENDED', 'IN_30', 'IN_60', 'LATER', 'NO_DATE'])
    assert.equal(endingGroupFor('2026-07-01', '2026-06-01'), 'IN_30', 'exactly 30 days is within 30')
  })
})
