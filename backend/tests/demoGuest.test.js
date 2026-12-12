import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { demoRefuses } from '../src/utils/demoRules.js'

describe('demo guest limits', () => {
  it('allows everyday work with made-up data', () => {
    for (const url of ['/api/properties', '/api/rooms', '/api/allocations/existing', '/api/payments', '/api/complaints']) assert.equal(demoRefuses(url, 'application/json'), false, url)
  })
  it('refuses settings, the gateway, invitations and uploads', () => {
    for (const url of ['/api/payment-settings/x', '/api/gateway/order', '/api/notification-settings/test', '/api/managers/invite', '/api/staff/1/reinvite', '/api/auth/me', '/api/id-check/start', '/api/jobs/run']) assert.equal(demoRefuses(url, 'application/json'), true, url)
    assert.equal(demoRefuses('/api/payments/1/proof', 'multipart/form-data; boundary=x'), true)
  })
})
