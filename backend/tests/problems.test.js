import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { cleanMessage, cleanPath, problemCode } from '../src/utils/problemRules.js'

describe('Problem codes', () => {
  it('are 6 letters without 0, O, 1 or I', () => {
    for (let i = 0; i < 500; i += 1) assert.match(problemCode(), /^[A-HJ-NP-Z2-9]{6}$/)
  })
  it('keep no phone, e-mail, quoted value or link', () => {
    const text = cleanMessage('Failed for "Asha Test" 9000000123 or +91 90000 00123, asha@livana.test at mongodb+srv://u:secret@host/db id 64b7f0c2a1b2c3d4e5f60718')
    assert.doesNotMatch(text, /Asha|9000|00123|asha|secret|64b7/)
    assert.match(text, /\[number\].*\[email\].*\[link\].*\[id\]/)
  })
  it('keep the address without its private parts', () => {
    assert.equal(cleanPath('/api/tenants/64b7f0c2a1b2c3d4e5f60718/link?phone=9000000123'), '/api/tenants/:id/link')
    assert.equal(cleanPath('/api/public/pass/abcdefghijklmnopqrstuvwxyz123'), '/api/public/pass/:id')
  })
})
