import assert from 'node:assert/strict'
import { after, before, describe, it } from 'node:test'
import express from 'express'

import cspRoutes, { reportsIn } from '../src/routes/cspRoutes.js'

describe('page-security reports', () => {
  let server
  let base
  const lines = []
  const realLog = console.log

  before(async () => {
    const app = express()
    app.use('/api/csp-reports', cspRoutes)
    await new Promise((resolve) => { server = app.listen(0, resolve) })
    base = `http://127.0.0.1:${server.address().port}/api/csp-reports`
    console.log = (...args) => { if (String(args[0]).startsWith('[csp]')) lines.push(args[0]); else realLog(...args) }
  })
  after(() => { console.log = realLog; server.close() })

  const send = (type, body) => fetch(base, { method: 'POST', headers: { 'content-type': type }, body: typeof body === 'string' ? body : JSON.stringify(body) })

  it('reads old and new report shapes', () => {
    assert.equal(reportsIn({ 'csp-report': { a: 1 } }).length, 1)
    assert.equal(reportsIn([{ type: 'csp-violation', body: { a: 1 } }]).length, 1)
    assert.equal(reportsIn({}).length, 0)
  })

  it('answers 204 and logs one short line for each content type', async () => {
    const old = await send('application/csp-report', { 'csp-report': { 'blocked-uri': 'https://evil.test/x.js', 'violated-directive': 'script-src', 'document-uri': 'https://livana.test/login' } })
    assert.equal(old.status, 204)
    const next = await send('application/reports+json', [{ type: 'csp-violation', body: { blockedURL: 'inline', effectiveDirective: 'script-src-elem', documentURL: 'https://livana.test/' } }])
    assert.equal(next.status, 204)
    assert.equal(lines.length, 2)
    assert.match(lines[0], /^\[csp\] blocked=https:\/\/evil\.test\/x\.js directive=script-src page=https:\/\/livana\.test\/login$/)
    assert.ok(lines[1].includes('directive=script-src-elem'))
  })

  it('answers 204 even for a broken body, and keeps the log on one line', async () => {
    assert.equal((await send('application/csp-report', '{not json')).status, 204)
    const before = lines.length
    await send('application/csp-report', { 'csp-report': { 'blocked-uri': 'a\nb[csp] fake' } })
    assert.equal(lines.length, before + 1)
    assert.ok(!lines.at(-1).includes('\n'))
  })
})

describe('page-security policy in vercel.json', () => {
  let policy
  let pageHeaders
  before(async () => {
    const { readFile } = await import('node:fs/promises')
    const vercel = JSON.parse(await readFile(new URL('../../vercel.json', import.meta.url), 'utf8'))
    pageHeaders = vercel.headers.find((h) => h.source === '/((?!api/).*)').headers
    policy = Object.fromEntries(pageHeaders.find((h) => h.key === 'Content-Security-Policy').value.split(';').map((part) => {
      const [name, ...values] = part.trim().split(/\s+/)
      return [name, values]
    }))
  })

  it('is enforced, not only reported', () => {
    assert.equal(pageHeaders.some((h) => h.key === 'Content-Security-Policy-Report-Only'), false)
    assert.deepEqual(policy['default-src'], ["'self'"])
    assert.deepEqual(policy['object-src'], ["'none'"])
    assert.deepEqual(policy['frame-ancestors'], ["'none'"])
    assert.ok(policy['report-uri'].includes('/api/csp-reports'))
  })

  it('allows the payment checkout script, its frames and its calls', () => {
    assert.ok(policy['script-src'].includes('https://checkout.razorpay.com'))
    assert.ok(policy['frame-src'].includes('https://api.razorpay.com'))
    assert.ok(policy['connect-src'].includes('https://api.razorpay.com'))
  })

  it('keeps what reading UPI screenshots in the browser needs, and nothing looser', () => {
    assert.ok(policy['script-src'].includes("'wasm-unsafe-eval'"))
    assert.ok(policy['worker-src'].includes('blob:'))
    assert.equal(policy['script-src'].includes("'unsafe-inline'"), false)
    assert.equal(policy['script-src'].includes("'unsafe-eval'"), false)
  })
})
