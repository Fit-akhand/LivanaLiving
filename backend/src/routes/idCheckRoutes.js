import express from 'express'
import { z } from 'zod'

import { protect } from '../middlewares/authMiddleware.js'
import { byUser, HOUR, rateLimit } from '../middlewares/rateLimit.js'
import { validate, validateParams } from '../middlewares/validateMiddleware.js'
import { handle, objectId } from '../utils/http.js'
import { aadhaarResult, idCheckStatus, startAadhaar, verifyPan } from '../services/idCheckService.js'

const router = express.Router()
router.use(protect)

// Each check costs money at Setu.
const limit = rateLimit({ name: 'id-check', windowMs: HOUR, max: 30, key: byUser, message: 'Too many ID checks. Try again in an hour, or type the details by hand.' })

router.get('/status', handle(() => idCheckStatus()))

router.post('/pan', limit, validate(z.object({
  propertyId: objectId,
  pan: z.string().trim().max(20),
  consent: z.literal(true, { error: 'Ask for their permission first.' }),
}).strict()), handle((req) => verifyPan({ user: req.user, propertyId: req.body.propertyId, pan: req.body.pan })))

router.post('/aadhaar', limit, validate(z.object({ propertyId: objectId }).strict()), handle(
  (req) => startAadhaar({ user: req.user, propertyId: req.body.propertyId }),
  { status: 201 }
))

router.get('/aadhaar/:requestId', validateParams(z.object({ requestId: z.string().regex(/^[A-Za-z0-9-]{8,100}$/, 'Invalid id.') })), handle(
  (req) => aadhaarResult({ user: req.user, requestId: req.params.requestId })
))

export default router
