import { describe, it } from 'node:test'
import assert from 'node:assert/strict'

import { audienceProblem, bedsStillOpen, moveInProblem, reservationOpen } from '../src/utils/reservationRules.js'

describe('online reservation rules', () => {
  it('takes move-in dates from today to 60 days ahead', () => {
    assert.equal(moveInProblem('2026-11-29', '2026-11-29'), null)
    assert.equal(moveInProblem('2027-01-28', '2026-11-29'), null)
    assert.match(moveInProblem('2027-01-29', '2026-11-29'), /60 days/)
    assert.match(moveInProblem('2026-11-28', '2026-11-29'), /past/)
    for (const bad of ['2026-02-30', 'tomorrow', '', undefined]) assert.ok(moveInProblem(bad, '2026-01-01'), String(bad))
  })

  it('follows who the property is for', () => {
    assert.equal(audienceProblem('ANY', 'OTHER'), null)
    assert.equal(audienceProblem('GIRLS', 'FEMALE'), null)
    assert.match(audienceProblem('GIRLS', 'MALE'), /girls/)
    assert.match(audienceProblem('BOYS', 'FEMALE'), /boys/)
  })

  it('stops taking money when every free bed already has a request', () => {
    assert.equal(bedsStillOpen(2, 1), 1)
    assert.equal(bedsStillOpen(1, 3), 0)
    assert.equal(bedsStillOpen(undefined, 0), 0)
  })

  it('is off unless the owner switched it on with an amount and a UPI ID', () => {
    const listing = { published: true, reserveEnabled: true, reserveAmount: 5000 }
    const payment = { upiId: 'test.only@invalid', isEnabled: true }
    assert.equal(reservationOpen(listing, payment), true)
    for (const [l, p] of [[{ ...listing, reserveEnabled: false }, payment], [{ ...listing, reserveAmount: null }, payment], [{ ...listing, published: false }, payment], [listing, null], [listing, { ...payment, upiId: null }], [listing, { ...payment, isEnabled: false }], [undefined, payment]]) {
      assert.equal(reservationOpen(l, p), false)
    }
  })
})
