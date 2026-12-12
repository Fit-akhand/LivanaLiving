import express from 'express'

import { MINUTE, rateLimit } from '../middlewares/rateLimit.js'

// Browsers send a note here when the page-security policy would have blocked something. One short line is
// logged per report. Nothing is stored and the answer is always 204.
const router = express.Router()

const clean = (value) => String(value ?? '').replace(/[\r\n\t]+/g, ' ').slice(0, 160)

// Old browsers send { "csp-report": {...} }; newer ones send a list of { type, body }.
export const reportsIn = (body) => {
  if (Array.isArray(body)) return body.map((r) => r?.body).filter(Boolean)
  if (body?.['csp-report']) return [body['csp-report']]
  return []
}

router.post(
  '/',
  rateLimit({ name: 'csp-reports', windowMs: MINUTE, max: 60 }),
  express.json({ type: ['application/csp-report', 'application/reports+json', 'application/json'], limit: '16kb' }),
  (req, res) => {
    for (const r of reportsIn(req.body).slice(0, 5)) {
      const blocked = r['blocked-uri'] ?? r.blockedURL
      const directive = r['effective-directive'] ?? r.effectiveDirective ?? r['violated-directive']
      const page = r['document-uri'] ?? r.documentURL
      console.log(`[csp] blocked=${clean(blocked)} directive=${clean(directive)} page=${clean(page)}`)
    }
    res.status(204).end()
  }
)

// A bad body must not become an error page: the answer is still 204.
router.use((_err, _req, res, _next) => res.status(204).end())

export default router
