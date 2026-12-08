import { describe, it } from 'node:test'
import assert from 'node:assert/strict'

import { bedState, bookingAccess, canBook, paymentMethodFor, paymentStatusFor, splitMoveInMoney, splitReceipts, tokenPaid } from '../src/utils/bookingRules.js'
import { statusAfterVisit } from '../src/utils/leadRules.js'
import { agreementGaps, isFullName, missingPersonDetails, properName, relationWords } from '../src/utils/licenceRules.js'
import { DEFAULT_TEMPLATES, PLACEHOLDERS } from '../src/constants/defaultTemplates.js'

describe('booking token', () => {
  it('adds up the receipts and names the payment state', () => {
    assert.equal(tokenPaid({ receipts: [{ amount: 1000 }, { amount: 500 }] }), 1500)
    assert.equal(paymentStatusFor(2000, 0), 'UNPAID')
    assert.equal(paymentStatusFor(2000, 1500), 'PARTIAL')
    assert.equal(paymentStatusFor(2000, 2000), 'PAID')
    assert.equal(paymentStatusFor(0, 500), 'PAID')
  })
})

describe('which beds can be booked', () => {
  const day = '2026-12-01'

  it('offers free beds and beds that empty in time', () => {
    assert.equal(bedState({ bedStatus: 'AVAILABLE', moveInDay: day }), 'FREE')
    assert.equal(bedState({ bedStatus: 'OCCUPIED', leavesOn: '2026-11-30', moveInDay: day }), 'FREES_ON')
    assert.ok(canBook('FREE') && canBook('FREES_ON'))
  })

  it('refuses held, occupied and unusable beds', () => {
    assert.equal(bedState({ bedStatus: 'AVAILABLE', held: true, moveInDay: day }), 'HELD')
    assert.equal(bedState({ bedStatus: 'OCCUPIED', moveInDay: day }), 'OCCUPIED')
    assert.equal(bedState({ bedStatus: 'MAINTENANCE', moveInDay: day }), 'MAINTENANCE')
    assert.equal(bedState({ bedStatus: 'AVAILABLE', roomStatus: 'MAINTENANCE', moveInDay: day }), 'MAINTENANCE')
    assert.equal(bedState({ bedStatus: 'AVAILABLE', roomStatus: 'INACTIVE', moveInDay: day }), 'UNAVAILABLE')
    assert.equal(bedState({ bedStatus: 'INACTIVE', moveInDay: day }), 'UNAVAILABLE')
  })

  it('offers a bed that empties later only from that day', () => {
    assert.equal(bedState({ bedStatus: 'OCCUPIED', leavesOn: '2026-12-02', moveInDay: day }), 'LATER')
    assert.equal(bedState({ bedStatus: 'OCCUPIED', leavesOn: '2026-12-02', moveInDay: '2026-12-02' }), 'FREES_ON')
    assert.ok(!canBook('LATER') && !canBook('MAINTENANCE'))
  })
})

describe('money at move-in', () => {
  it('takes the token off the first rent unless told otherwise', () => {
    const money = splitMoveInMoney({ token: 2000, firstMonthRent: 8000, agreedDeposit: 10000 })
    assert.deepEqual([money.rentFromToken, money.rentPending, money.deposit], [2000, 6000, 0])
  })

  it('sends anything above the rent to the deposit, keeping each receipt’s details', () => {
    const money = splitMoveInMoney({ token: 12000, firstMonthRent: 8000, agreedDeposit: 10000 })
    assert.deepEqual([money.rentFromToken, money.depositFromToken, money.rentPending, money.depositPending], [8000, 4000, 0, 6000])
    const split = splitReceipts([{ amount: 5000, method: 'UPI' }, { amount: 7000, method: 'CASH' }], 8000)
    assert.deepEqual(split.rent, [{ amount: 5000, method: 'UPI' }, { amount: 3000, method: 'CASH' }])
    assert.deepEqual(split.deposit, [{ amount: 4000, method: 'CASH' }])
    assert.throws(() => splitMoveInMoney({ token: 20000, firstMonthRent: 8000, agreedDeposit: 10000 }), /deposit/)
  })

  it('puts the token towards the deposit and reports what is pending', () => {
    const money = splitMoveInMoney({ token: 2000, tokenAppliesTo: 'DEPOSIT', depositNow: 5000, rentNow: 8000, firstMonthRent: 8000, agreedDeposit: 10000 })
    assert.equal(money.deposit, 7000)
    assert.equal(money.depositPending, 3000)
    assert.equal(money.rentPending, 0)
    assert.equal(money.rentFromToken, 0)
  })

  it('can put the token towards rent instead', () => {
    const money = splitMoveInMoney({ token: 2000, tokenAppliesTo: 'RENT', rentNow: 1000, firstMonthRent: 8000, agreedDeposit: 10000 })
    assert.equal(money.deposit, 0)
    assert.equal(money.rentFromToken, 2000)
    assert.equal(money.rentPending, 5000)
  })

  it('refuses more money than is due', () => {
    assert.throws(() => splitMoveInMoney({ token: 2000, tokenAppliesTo: 'DEPOSIT', depositNow: 9000, agreedDeposit: 10000, firstMonthRent: 8000 }), /deposit/)
    assert.throws(() => splitMoveInMoney({ rentNow: 9000, firstMonthRent: 8000 }), /rent/)
  })

  it('records bank transfers as online payments', () => {
    assert.equal(paymentMethodFor('BANK_TRANSFER'), 'ONLINE')
    assert.equal(paymentMethodFor('UPI'), 'UPI')
    assert.equal(paymentMethodFor('OTHER'), 'CASH')
  })
})

describe('who can complete a move-in', () => {
  const all = ['MANAGE_BOOKINGS', 'ADD_TENANTS', 'ADD_ALLOCATIONS', 'ADD_DUES']

  it('needs every permission the move-in uses', () => {
    assert.equal(bookingAccess({ role: 'STAFF', permissions: all }).moveIn, true)
    const short = bookingAccess({ role: 'STAFF', permissions: all.slice(0, 3) })
    assert.equal(short.moveIn, false)
    assert.deepEqual(short.missing, ['Create rent dues'])
  })

  it('lets only the owner and permitted managers verify money', () => {
    assert.equal(bookingAccess({ role: 'BUSINESS_OWNER' }).verify, true)
    assert.equal(bookingAccess({ role: 'STAFF', permissions: [...all, 'VERIFY_PAYMENTS'] }).verify, false)
    assert.equal(bookingAccess({ role: 'PROPERTY_MANAGER', permissions: ['VERIFY_PAYMENTS'] }).verify, true)
  })
})

describe('lead stages', () => {
  it('moves a lead forward as rooms are shown', () => {
    assert.equal(statusAfterVisit('NEW', 'PLANNED'), 'VISIT_SCHEDULED')
    assert.equal(statusAfterVisit('VISIT_SCHEDULED', 'LIKED'), 'VISITED')
    assert.equal(statusAfterVisit('VISITED', 'PLANNED'), 'VISITED')
    assert.equal(statusAfterVisit('VISIT_SCHEDULED', 'NO_SHOW'), 'CONTACTED')
  })

  it('does not move back a booked, joined or closed lead', () => {
    for (const status of ['BOOKED', 'CONVERTED', 'LOST']) assert.equal(statusAfterVisit(status, 'LIKED'), status)
  })
})

describe('empty dates', () => {
  it('stay empty instead of becoming 1970', async () => {
    const { optionalDate } = await import('../src/utils/http.js')
    assert.equal(optionalDate.parse(null), null)
    assert.equal(optionalDate.parse(''), null)
    assert.equal(optionalDate.parse(undefined), undefined)
    assert.equal(optionalDate.parse('2026-12-01').toISOString().slice(0, 10), '2026-12-01')
  })
})

describe('a complete licence', () => {
  it('wants first and last names, in any script', () => {
    assert.ok(isFullName('Asha Rao') && isFullName('Mohd. Irfan Khan') && isFullName('आशा राव'))
    for (const half of ['Asha', 'A. Rao', 'Asha R', '', '  ']) assert.equal(isFullName(half), false, half)
  })

  it('tidies names typed in one case and leaves the rest', () => {
    assert.equal(properName('  rajesh   SINGH '), 'Rajesh Singh')
    assert.equal(properName("d'souza mcDonald"), "D'Souza mcDonald")
  })

  it('says son of or daughter of', () => {
    assert.deepEqual(['MALE', 'FEMALE', 'OTHER'].map(relationWords), ['son of', 'daughter of', 'child of'])
    assert.ok(DEFAULT_TEMPLATES.AGREEMENT.body.includes('{{relation}} {{fatherName}}'))
    assert.equal(DEFAULT_TEMPLATES.AGREEMENT.body.includes('son/daughter'), false)
    assert.ok(PLACEHOLDERS.AGREEMENT.some(([key]) => key === 'relation'))
  })

  it('lists what is missing about the person', () => {
    const details = { fatherName: 'Ramesh Kumar', motherName: 'Sunita', permanentAddress: 'x', idType: 'PAN', idLast4: '1234' }
    assert.deepEqual(missingPersonDetails({ name: 'Asha Rao', gender: 'FEMALE', details }), ['Mother’s full name (first and last name)'])
    assert.deepEqual(missingPersonDetails({ name: 'Asha Rao', gender: 'FEMALE', details: { ...details, singleNameOk: true } }), [])
    assert.equal(missingPersonDetails({ name: '', gender: null, details: {} }).length, 7)
  })

  it('finds every blank the wording would leave', () => {
    const gaps = agreementGaps({ body: '{{tenantName}} {{fatherName}} {{city}} {{lateFeeRule}} {{typo}}', values: { tenantName: 'Asha', fatherName: null, city: 'Pune', lateFeeRule: '' }, labels: {} })
    assert.deepEqual(gaps.map((g) => g.key), ['tenantName', 'fatherName', 'typo'])
  })
})
