import { describe, it } from 'node:test'
import assert from 'node:assert/strict'

import { bedMapState } from '../src/utils/bedMapRules.js'
import { addMonthsToDay, agreementEndDay, endingGroup, reminderDue } from '../src/utils/agreementDates.js'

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
  it('ends the day before the same day months later', () => {
    assert.equal(agreementEndDay('2026-12-01', 11), '2027-10-31')
    assert.equal(agreementEndDay('2026-11-26', 11), '2027-10-25')
    assert.equal(addMonthsToDay('2027-01-31', 1), '2027-02-28')
    assert.equal(agreementEndDay('2028-01-31', 1), '2028-02-28')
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
