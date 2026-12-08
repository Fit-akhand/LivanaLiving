import { afterEach, beforeEach, describe, it } from 'node:test'
import assert from 'node:assert/strict'

import { cleanValue, templateKeyFor, WHATSAPP_TEMPLATES, whatsappTemplate } from '../src/messaging/whatsappTemplates.js'
import { TEMPLATES, TYPE_GROUP } from '../src/messaging/templates.js'
import { sendOnChannel } from '../src/messaging/messenger.js'
import { updateNotificationSettingsSchema } from '../src/validators/notificationSettingsValidator.js'

const SID = `HX${'a1'.repeat(16)}`

describe('WhatsApp template wording', () => {
  it('has a template for every message the app sends', () => {
    // The sign-the-document message is no longer sent: agreements are signed on the spot.
    for (const type of Object.keys(TYPE_GROUP).filter((t) => t !== 'DOCUMENT_TO_SIGN')) {
      assert.ok(TEMPLATES[type], type)
      assert.ok(Object.values(WHATSAPP_TEMPLATES).some((t) => t.type === type), `no WhatsApp template for ${type}`)
    }
  })

  for (const [key, t] of Object.entries(WHATSAPP_TEMPLATES)) {
    it(`${key} follows Meta’s rules`, () => {
      const numbers = [...t.body.matchAll(/\{\{(\d+)\}\}/g)].map((m) => Number(m[1]))
      assert.deepEqual(numbers, t.blanks.map((_, i) => i + 1), 'blanks are numbered 1, 2, 3 … once each')
      assert.ok(!/^\s*\{\{/.test(t.body), 'does not start with a blank')
      assert.ok(!/\}\}[\s.!?]*$/.test(t.body), 'does not end with a blank')
      assert.ok(!/\}\}\s*\{\{/.test(t.body), 'blanks are not side by side')
      assert.ok(!/[\n\t]| {5}/.test(t.body), 'one paragraph')
      const words = t.body.replace(/\{\{\d+\}\}/g, ' ').split(/\s+/).filter((w) => /\p{L}/u.test(w)).length
      assert.ok(words >= 2 * numbers.length + 1, `${words} fixed words for ${numbers.length} blanks`)
      assert.ok(t.body.length <= 1024)
    })
  }

  it('picks the right wording for the situation', () => {
    assert.equal(templateKeyFor('RENT_REMINDER', { daysLeft: 3 }), 'rent_due_soon')
    assert.equal(templateKeyFor('RENT_REMINDER', { daysLeft: 0 }), 'rent_due_today')
    assert.equal(templateKeyFor('KYC_REVIEWED', { approved: true }), 'documents_verified')
    assert.equal(templateKeyFor('KYC_REVIEWED', { approved: false }), 'documents_need_fix')
    assert.equal(templateKeyFor('SOMETHING_ELSE'), null)
  })

  it('fills every blank with one non-empty line', () => {
    assert.equal(cleanValue('two\nlines\t here'), 'two lines here')
    assert.equal(cleanValue(''), '-')
    assert.equal(cleanValue(0), '0')
    assert.equal(cleanValue('x'.repeat(500)).length, 300)
    for (const [key, t] of Object.entries(WHATSAPP_TEMPLATES)) {
      const filled = whatsappTemplate({ type: t.type, vars: { approved: key === 'documents_verified', daysLeft: key === 'rent_due_soon' ? 2 : 0 }, settings: { whatsappTemplates: { [templateKeyFor(t.type, { approved: key === 'documents_verified', daysLeft: key === 'rent_due_soon' ? 2 : 0 })]: SID } } })
      for (const value of Object.values(filled.variables)) assert.ok(value && !value.includes('\n') && !/undefined|null|NaN|Invalid Date/.test(value), `${key}: ${value}`)
    }
  })

  it('accepts only Twilio template ids for known messages', () => {
    assert.deepEqual(updateNotificationSettingsSchema.parse({ whatsappTemplates: { rent_overdue: SID, test_message: '' } }).whatsappTemplates, { rent_overdue: SID })
    assert.equal(updateNotificationSettingsSchema.safeParse({ whatsappTemplates: { rent_overdue: 'HX123' } }).success, false)
    assert.equal(updateNotificationSettingsSchema.safeParse({ whatsappTemplates: { made_up: SID } }).success, false)
  })
})

describe('sending through Twilio (pretend)', () => {
  const saved = {}
  const calls = []
  let realFetch

  beforeEach(() => {
    for (const key of ['WHATSAPP_PROVIDER', 'TWILIO_ACCOUNT_SID', 'TWILIO_AUTH_TOKEN', 'TWILIO_WHATSAPP_FROM', 'WHATSAPP_ALLOW_FREE_TEXT']) saved[key] = process.env[key]
    Object.assign(process.env, { WHATSAPP_PROVIDER: 'twilio', TWILIO_ACCOUNT_SID: 'ACtest', TWILIO_AUTH_TOKEN: 'test', TWILIO_WHATSAPP_FROM: '+14155238886' })
    delete process.env.WHATSAPP_ALLOW_FREE_TEXT
    calls.length = 0
    realFetch = globalThis.fetch
    // Nothing leaves this computer.
    globalThis.fetch = async (url, options) => { calls.push({ url, body: new URLSearchParams(options.body) }); return { ok: true, status: 201, json: async () => ({ sid: 'SMtest' }) } }
  })
  afterEach(() => {
    globalThis.fetch = realFetch
    for (const [key, value] of Object.entries(saved)) { if (value === undefined) delete process.env[key]; else process.env[key] = value }
  })

  const settings = { whatsappTemplates: { rent_overdue: SID } }
  const vars = { name: 'Asha', balance: 8000, billingMonth: '2026-11', property: 'P', dueDate: '2026-11-05', daysOverdue: 3 }

  it('sends the template id and values instead of text', async () => {
    const template = whatsappTemplate({ type: 'RENT_OVERDUE', vars, settings })
    const result = await sendOnChannel({ channel: 'WHATSAPP', to: '9000045678', body: template.text, template })
    assert.equal(result.status, 'SENT')
    const sent = calls[0].body
    assert.equal(sent.get('ContentSid'), SID)
    assert.equal(sent.get('Body'), null)
    assert.equal(sent.get('To'), 'whatsapp:+919000045678')
    assert.deepEqual(JSON.parse(sent.get('ContentVariables')), { 1: 'Asha', 2: 'Rs. 8,000', 3: '2026-11', 4: 'P', 5: '05 Nov 2026', 6: '3' })
  })

  it('does not send plain text without a template, and says it can be retried', async () => {
    const result = await sendOnChannel({ channel: 'WHATSAPP', to: '9000045678', body: 'hello' })
    assert.deepEqual([result.status, result.retry, calls.length], ['SKIPPED', true, 0])
    assert.match(result.error, /template/)
  })

  it('allows plain text for the test button and for the sandbox switch', async () => {
    assert.equal((await sendOnChannel({ channel: 'WHATSAPP', to: '9000045678', body: 'test', freeText: true })).status, 'SENT')
    process.env.WHATSAPP_ALLOW_FREE_TEXT = 'true'
    assert.equal((await sendOnChannel({ channel: 'WHATSAPP', to: '9000045678', body: 'sandbox' })).status, 'SENT')
    assert.deepEqual(calls.map((c) => c.body.get('Body')), ['test', 'sandbox'])
  })
})
