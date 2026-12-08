import { describe, it } from 'node:test'
import assert from 'node:assert/strict'

import { supportRefusal } from '../src/utils/supportRules.js'

const refused = (method, url, extra = {}) => supportRefusal({ method, url, ...extra })

describe('what the maintenance login may do', () => {
  it('may look at everything', () => {
    for (const url of ['/api/payment-settings/property/1', '/api/pricing/property/1', '/api/payments', '/api/support/access']) {
      assert.equal(refused('GET', url), null)
    }
  })

  it('never changes money, prices, agreements or accounts, and never deletes', () => {
    for (const [method, url] of [
      ['PUT', '/api/payment-settings/property/1'], ['PATCH', '/api/payment-settings/property/1/disable'],
      ['PUT', '/api/pricing/property/1'], ['POST', '/api/pricing/property/1/residents'], ['PUT', '/api/listings/1'],
      ['POST', '/api/payments'], ['POST', '/api/payments/1/verify'], ['POST', '/api/payments/1/reject'], ['PUT', '/api/deposits/1'],
      ['POST', '/api/advances'], ['POST', '/api/advances/1/return'], ['POST', '/api/tenants/1/agreement/renew'], ['POST', '/api/tenants/1/extension/decline'],
      ['POST', '/api/onboarding/1/deposit-payments'], ['POST', '/api/reservations/1/approve'], ['POST', '/api/bookings/1/receipts'], ['POST', '/api/bookings/1/move-in'],
      ['POST', '/api/enquiries/1/referral/pay'], ['POST', '/api/payroll/1/pay'], ['POST', '/api/managers/invite'], ['PATCH', '/api/staff/1'],
      ['PATCH', '/api/support/access/1'], ['POST', '/api/documents/1/countersign'], ['POST', '/api/documents/1/sign-in-person'],
      ['POST', '/api/tenants/1/agreement'], ['PUT', '/api/document-templates/AGREEMENT'], ['POST', '/api/tenants/1/invite'], ['POST', '/api/tenants/1/link'],
      ['POST', '/api/rent/plans'], ['PUT', '/api/finance-settings'], ['POST', '/api/expenses'],
      ['DELETE', '/api/rooms/1'], ['DELETE', '/api/beds/1/permanent'],
    ]) assert.match(refused(method, url) || '', /maintenance login/, `${method} ${url}`)
    // Spelling the address differently does not help.
    assert.ok(refused('PUT', '/API/Payment-Settings/property/1?x=1'))
    assert.ok(refused('PUT', '/api//pricing/property/1'))
    assert.ok(refused('POST', '/api/bookings', { body: { receipt: { amount: 1 } } }))
  })

  it('may make ordinary changes', () => {
    for (const [method, url] of [['POST', '/api/rooms'], ['PUT', '/api/properties/1'], ['POST', '/api/bookings'], ['PUT', '/api/food-menu/1'], ['PATCH', '/api/complaints/1']]) {
      assert.equal(refused(method, url, { body: {} }), null, `${method} ${url}`)
    }
  })

  it('only looks while viewing someone else, and can always leave', () => {
    assert.match(refused('POST', '/api/me/guests', { viewing: true }), /only looking/)
    assert.ok(refused('PUT', '/api/rooms/1', { viewing: true }))
    assert.equal(refused('GET', '/api/me/dashboard', { viewing: true }), null)
    assert.equal(refused('DELETE', '/api/support/view', { viewing: true }), null)
    assert.equal(refused('POST', '/api/auth/logout', { viewing: true }), null)
  })
})
