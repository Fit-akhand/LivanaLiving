import { describe, it } from 'node:test'
import assert from 'node:assert/strict'

import { bedMapState } from '../src/utils/bedMapRules.js'
import { addMonthsToDay, agreementEndDay, cycleDayFor, cycleStartOf, endingGroup, reminderDue, rentCycleFor } from '../src/utils/agreementDates.js'

const bed = (over) => bedMapState({ roomStatus: 'ACTIVE', bedStatus: 'AVAILABLE', ...over })

describe('room map colours', () => {
  it('separates vacant, booked, occupied and vacating beds', () => {
    assert.equal(bed({}), 'VACANT')
    assert.equal(bed({ held: true }), 'BOOKED')
    assert.equal(bed({ bedStatus: 'OCCUPIED', resident: { status: 'ACTIVE' } }), 'OCCUPIED')
    assert.equal(bed({ bedStatus: 'OCCUPIED', resident: { status: 'NOTICE_PERIOD' }, held: true }), 'VACATING')
    assert.equal(bed({ bedStatus: 'OCCUPIED' }), 'OCCUPIED')
  })

  it('shows maintenance and inactive beds and rooms', () => {
    assert.equal(bed({ bedStatus: 'MAINTENANCE' }), 'MAINTENANCE')
    assert.equal(bed({ roomStatus: 'MAINTENANCE' }), 'MAINTENANCE')
    assert.equal(bed({ bedStatus: 'INACTIVE' }), 'INACTIVE')
    assert.equal(bed({ roomStatus: 'INACTIVE', held: true }), 'INACTIVE')
  })

  it('keeps showing a resident in a room marked for maintenance', () => {
    assert.equal(bed({ roomStatus: 'MAINTENANCE', resident: { status: 'ACTIVE' } }), 'OCCUPIED')
  })
})

describe('agreement dates', () => {
  it('picks the rent cycle from the move-in day (1–14 -> 1st, 15–31 -> 15th)', () => {
    assert.equal(cycleDayFor('2026-12-01'), 1)
    assert.equal(cycleDayFor('2026-12-14'), 1)
    assert.equal(cycleDayFor('2026-12-15'), 15)
    assert.equal(cycleDayFor('2026-12-31'), 15)
    assert.deepEqual(rentCycleFor('2026-12-05'), { cycle: '1 to 7', dueDay: 1 })
    assert.deepEqual(rentCycleFor('2026-12-20'), { cycle: '15 to 20', dueDay: 15 })
    assert.equal(cycleStartOf('2026-12-05'), '2026-12-01')
    assert.equal(cycleStartOf('2026-12-20'), '2026-12-15')
  })

  it('lines the agreement end date up with the rent cycle', () => {
    assert.equal(agreementEndDay('2026-12-05', 3), '2027-02-28')
    assert.equal(agreementEndDay('2026-12-20', 3), '2027-03-14')
    assert.equal(agreementEndDay('2026-12-01', 11), '2027-10-31')
    assert.equal(agreementEndDay('2026-11-26', 11), '2027-10-14')
    assert.equal(addMonthsToDay('2027-01-31', 1), '2027-02-28')
    assert.equal(agreementEndDay('2028-01-31', 1), '2028-02-14')
  })

  it('sorts end dates into ended, this month, next month and later', () => {
    const today = '2026-11-26'
    assert.deepEqual(['2026-11-25', '2026-11-26', '2026-12-31', '2027-01-01'].map((d) => endingGroup(d, today)), ['ENDED', 'THIS_MONTH', 'NEXT_MONTH', 'LATER'])
    assert.equal(endingGroup('2027-01-15', '2026-12-10'), 'NEXT_MONTH')
  })

  it('reminds from one month before until the end', () => {
    assert.ok(!reminderDue('2026-12-27', '2026-11-26'))
    assert.ok(reminderDue('2026-12-26', '2026-11-26'))
    assert.ok(reminderDue('2026-11-26', '2026-11-26'))
    assert.ok(!reminderDue('2026-11-25', '2026-11-26'))
  })
})
