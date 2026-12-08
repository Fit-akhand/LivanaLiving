// Every account number, IFSC and UPI ID here is made up.
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'

import { bankDetailsOf, isAccountNumber, isIfsc, isUpiId, maskAccountNumber, missingBankFields, settingsChanges } from '../src/utils/bankRules.js'
import { createPaymentSettingsSchema, updatePaymentSettingsSchema } from '../src/validators/paymentSettingsValidator.js'
import { MANAGER_ALLOWED_PERMISSIONS } from '../src/constants/managerPermissions.js'
import { createTenantPaymentSchema } from '../src/validators/tenantPaymentValidator.js'

const bank = { accountHolderName: 'Test Account Only', accountNumber: '000011112222', ifsc: 'TEST0000001', bankName: 'Test Bank' }

describe('bank details', () => {
  it('checks the formats', () => {
    assert.ok(isAccountNumber('000011112222') && isAccountNumber('123456789'))
    for (const bad of ['12345678', '1234567890123456789', '00000000000', '12345abc90', '']) assert.equal(isAccountNumber(bad), false, bad)
    assert.ok(isIfsc('TEST0000001') && isIfsc('FAKE0AB12C3'))
    for (const bad of ['TEST1000001', 'TES00000001', 'test0000001', 'TEST000001']) assert.equal(isIfsc(bad), false, bad)
    assert.ok(isUpiId('test.only@invalid'))
    for (const bad of ['no-at-sign', 'a@b', 'two@@signs', 'x y@bank']) assert.equal(isUpiId(bad), false, bad)
  })

  it('tidies what was typed', () => {
    const parsed = updatePaymentSettingsSchema.parse({ accountNumber: '0000 1111-2222', ifsc: ' test0000001 ', upiId: '' })
    assert.deepEqual(parsed, { accountNumber: '000011112222', ifsc: 'TEST0000001', upiId: null })
  })

  it('never repeats a rejected value in the error', () => {
    const result = createPaymentSettingsSchema.safeParse({ upiId: 'secret value', accountNumber: '98765', ifsc: 'WRONGIFSC99' })
    assert.equal(result.success, false)
    const said = JSON.stringify(result.error.issues.map((i) => i.message))
    for (const value of ['secret value', '98765', 'WRONGIFSC99']) assert.equal(said.includes(value), false)
  })

  it('refuses fields it does not know', () => {
    assert.equal(updatePaymentSettingsSchema.safeParse({ organization: 'x' }).success, false)
    assert.equal(updatePaymentSettingsSchema.safeParse({ qrImageUrl: 'javascript:alert(1)' }).success, false)
  })

  it('wants all four bank fields or none', () => {
    assert.deepEqual(missingBankFields({}), [])
    assert.deepEqual(missingBankFields(bank), [])
    assert.deepEqual(missingBankFields({ accountNumber: bank.accountNumber }), ['accountHolderName', 'ifsc', 'bankName'])
    assert.equal(bankDetailsOf({ ...bank, ifsc: null }), null)
    assert.deepEqual(bankDetailsOf({ ...bank, upiId: 'x@y' }), bank)
  })

  it('records changes with the account number masked', () => {
    assert.equal(maskAccountNumber('000011112222'), '••••2222')
    const changes = settingsChanges({ accountNumber: '000011112222', bankName: 'Test Bank' }, { accountNumber: '000033334444', bankName: 'Test Bank' })
    assert.deepEqual(changes, [{ field: 'accountNumber', label: 'Account number', from: '••••2222', to: '••••4444' }])
  })

  it('does not let a manager be given the right to change payment details', () => {
    assert.equal(MANAGER_ALLOWED_PERMISSIONS.includes('MANAGE_PAYMENT_SETTINGS'), false)
    assert.ok(MANAGER_ALLOWED_PERMISSIONS.includes('VIEW_PAYMENT_SETTINGS'))
  })

  it('accepts a bank transfer reference from a resident', () => {
    const base = { rentDueId: 'a'.repeat(24), amount: 100, paymentDate: '2026-11-29' }
    const ok = (method, transactionReference) => createTenantPaymentSchema.safeParse({ ...base, method, transactionReference }).success
    assert.ok(ok('UPI', '123456789012'))
    assert.ok(ok('ONLINE', 'testn26333000001'))
    assert.equal(ok('UPI', 'TESTN26333000001'), false)
    assert.equal(ok('ONLINE', 'short'), false)
    assert.equal(ok('CASH', '123456789012'), false)
  })
})
