import express from 'express'
import { z } from 'zod'

import { protect } from '../middlewares/authMiddleware.js'
import { validate, validateParams, validateQuery } from '../middlewares/validateMiddleware.js'
import { handle, idParam, objectId } from '../utils/http.js'
import { collectDeposit, getOnboarding, listIncomplete } from '../services/onboardingService.js'
import { saveKeyOf } from '../services/saveOnce.js'
import { moneyReceived } from './bookingRoutes.js'

const router = express.Router()
router.use(protect)

router.get('/', validateQuery(z.object({ propertyId: objectId.optional() })), handle((req) => listIncomplete({ user: req.user, ...req.validatedQuery })))

router.get('/:tenantId', validateParams(idParam('tenantId')), handle((req) => getOnboarding({ user: req.user, tenantId: req.params.tenantId })))

router.post('/:tenantId/deposit-payments', validateParams(idParam('tenantId')), validate(moneyReceived.extend({ receivedOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Enter a valid date.').optional() })), handle(
  (req) => collectDeposit({ user: req.user, key: saveKeyOf(req), tenantId: req.params.tenantId, data: req.body }),
  { status: 201, message: 'Deposit payment recorded.' }
))

export default router
