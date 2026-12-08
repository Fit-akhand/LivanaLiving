import { describe, it } from 'node:test'
import assert from 'node:assert/strict'

import { addressLine, fatherFrom, isoDate, personFromAadhaar } from '../src/utils/setuMapping.js'

describe('Setu answers into the ID form', () => {
  it('reads dates and refuses impossible ones', () => {
    assert.equal(isoDate('01-02-1999'), '1999-02-01')
    assert.equal(isoDate('31-02-1999'), null)
    assert.equal(isoDate('1999'), null)
    assert.equal(isoDate(''), null)
  })

  it('joins an address once per place', () => {
    assert.equal(addressLine({ house: '12', street: '', vtc: 'Raipatti', locality: 'raipatti', district: 'Gopalganj', state: 'Bihar', pin: '841428', country: 'India' }), '12, raipatti, Gopalganj, Bihar, 841428')
    assert.equal(addressLine(), '')
  })

  it('takes the father’s name only when the card says whose child they are', () => {
    assert.equal(fatherFrom('S/O RAM KUMAR'), 'Ram Kumar')
    assert.equal(fatherFrom('D/O: Ram Kumar'), 'Ram Kumar')
    assert.equal(fatherFrom('W/O Ram Kumar'), '')
    assert.equal(fatherFrom('C/O Ram Kumar'), '')
    assert.equal(fatherFrom(undefined), '')
  })

  it('keeps only the last four Aadhaar digits and skips what is missing', () => {
    const person = personFromAadhaar({ name: 'ASHA RAO', gender: 'F', dateOfBirth: '05-06-2001', maskedNumber: 'xxxx-xxxx-1234', address: { careOf: 'D/O Mohan Rao', state: 'Haryana' }, photo: '' })
    assert.deepEqual(person, { name: 'Asha Rao', gender: 'FEMALE', papers: { dateOfBirth: '2001-06-05', permanentAddress: 'Haryana', fatherName: 'Mohan Rao', idType: 'AADHAAR', idNumber: '1234' } })
    assert.deepEqual(personFromAadhaar({}), { papers: { idType: 'AADHAAR' } })
    assert.match(personFromAadhaar({ photo: '/9j/'.padEnd(120, 'A') }).photo, /^data:image\/jpeg;base64,/)
    assert.equal(personFromAadhaar({ photo: 'javascript:alert(1)' }).photo, undefined)
  })
})
