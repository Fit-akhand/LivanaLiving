import express from 'express'
import { z } from 'zod'

import { protect } from '../middlewares/authMiddleware.js'
import { authorizeRoles } from '../middlewares/roleMiddleware.js'
import { validate, validateParams, validateQuery } from '../middlewares/validateMiddleware.js'
import { handle, idParam, objectId } from '../utils/http.js'
import { ADVANCE_METHODS } from '../utils/advanceRules.js'
import { advanceSummary, cancelAdvance, listAdvances, returnAdvance, takeAdvance, updateAdvance } from '../services/advanceService.js'
import { saveKeyOf } from '../services/saveOnce.js'
import { MONTH_PATTERN } from '../utils/dueState.js'

const day = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/, 'Choose a date.')
const amount = z.number().int('Enter whole rupees.').min(1, 'Enter the amount.').max(1000000, 'That amount is too large.')
const method = z.enum(ADVANCE_METHODS, { message: 'Choose how it was paid.' })
const note = z.string().trim().max(200).optional()
const forMonth = z.string().regex(MONTH_PATTERN, 'Choose a month.')

// Rent paid early: the owner and managers only. Staff have no part in it.
const router = express.Router()
router.use(protect, authorizeRoles('BUSINESS_OWNER', 'LANDLORD', 'PROPERTY_MANAGER'))

router.get('/', validateQuery(z.object({ tenantId: objectId.optional(), propertyId: objectId.optional() })), handle(
  (req) => listAdvances({ user: req.user, ...req.validatedQuery })
))

router.get('/summary', validateQuery(z.object({ from: day, to: day, propertyId: objectId.optional() })
  .refine((q) => q.from <= q.to, { message: 'The first date must not be after the last.' })), handle(
  (req) => advanceSummary({ user: req.user, ...req.validatedQuery })
))

router.post('/', validate(z.object({
  tenantId: objectId, amount, method, forMonth: forMonth.optional(), receivedOn: day.optional(), reference: z.string().trim().max(100).optional(), note,
}).strict()), handle(
  (req) => takeAdvance({ user: req.user, key: saveKeyOf(req), data: req.body }),
  { status: 201, message: 'Advance recorded.' }
))

router.patch('/:id', validateParams(idParam()), validate(z.object({
  amount: amount.optional(), method: method.optional(), forMonth: forMonth.optional(), receivedOn: day.optional(),
  reference: z.string().trim().max(100).nullable().optional(), note: z.string().trim().max(200).nullable().optional(),
}).strict().refine((b) => Object.keys(b).length > 0, { message: 'Change something.' })), handle(
  (req) => updateAdvance({ user: req.user, id: req.params.id, data: req.body }),
  { message: 'Advance changed.' }
))

router.post('/:id/return', validateParams(idParam()), validate(z.object({ amount, method, returnedOn: day.optional(), note }).strict()), handle(
  (req) => returnAdvance({ user: req.user, key: saveKeyOf(req), id: req.params.id, data: req.body }),
  { message: 'Return recorded.' }
))

router.post('/:id/cancel', validateParams(idParam()), validate(z.object({ reason: z.string().trim().min(3, 'Say why.').max(200) }).strict()), handle(
  (req) => cancelAdvance({ user: req.user, id: req.params.id, reason: req.body.reason }),
  { message: 'Entry cancelled.' }
))

export default router
