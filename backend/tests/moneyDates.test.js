import { describe, it } from 'node:test'
import assert from 'node:assert/strict'

import { byCategory, currentMonth, dayRange, groupByDay, monthRange } from '../src/utils/moneyDates.js'

const inside = (range, value) => new Date(value) >= range.start && new Date(value) < range.end

describe('months and days in India', () => {
  it('turns over at midnight in India', () => {
    assert.equal(currentMonth(new Date('2026-11-30T18:29:00Z')), '2026-11')
    assert.equal(currentMonth(new Date('2026-11-30T18:31:00Z')), '2026-12')
  })

  it('includes the whole month and nothing else', () => {
    const november = monthRange('2026-11')
    assert.ok(inside(november, '2026-11-01'))
    assert.ok(inside(november, '2026-11-30'))
    assert.ok(inside(november, '2026-11-30T18:00:00Z'))
    assert.ok(!inside(november, '2026-10-31'))
    assert.ok(!inside(november, '2026-12-01'))
    assert.ok(inside(monthRange('2026-12'), '2026-12-31'))
    assert.ok(!inside(monthRange('2026-12'), '2027-01-01'))
  })

  it('covers one day', () => {
    const day = dayRange('2026-11-26')
    assert.ok(inside(day, '2026-11-26'))
    assert.ok(!inside(day, '2026-11-25'))
    assert.ok(!inside(day, '2026-11-27'))
  })
})

describe('expenses by day', () => {
  const rows = [
    { expenseDate: '2026-11-25', amount: 300, category: 'FOOD' },
    { expenseDate: '2026-11-26', amount: 500, category: 'WATER' },
    { expenseDate: '2026-11-26', amount: 200, category: 'FOOD' },
  ]

  it('adds up each day, newest first', () => {
    assert.deepEqual(groupByDay(rows).map((d) => [d.date, d.total, d.count]), [['2026-11-26', 700, 2], ['2026-11-25', 300, 1]])
  })

  it('adds up each category, largest first', () => {
    assert.deepEqual(byCategory(rows), [{ category: 'FOOD', total: 500 }, { category: 'WATER', total: 500 }])
  })
})
