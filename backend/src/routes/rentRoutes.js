import express from 'express'
import { MAX_BY_HAND, listToRemind, sendByHand } from '../services/rentReminderService.js'
import { z } from 'zod'

import {
  createRentPlan,
  generateRentDue,
  generateMonthlyDues,
  getRentPlans,
  getRentDues,
  getTenantRentPaymentInfo,
} from '../controllers/rentController.js'

import { protect } from '../middlewares/authMiddleware.js'
import { handle, idParam, objectId } from '../utils/http.js'
import { oneDue, rentPage, tenantPending } from '../services/moneyLists.js'
import { saveTenantRentPlan } from '../services/rentPlanEditService.js'

import {
  validate,
  validateParams,
  validateQuery,
} from '../middlewares/validateMiddleware.js'

import {
  createRentPlanSchema,
  rentPlanIdParamSchema,
  generateRentDueSchema,
  generateMonthlyDuesSchema,
  rentDueIdParamSchema,
} from '../validators/rentValidator.js'

const router = express.Router()


// One resident's monthly rent and the day their rent cycle starts.
router.put(
  '/tenant/:tenantId/plan',
  protect,
  validateParams(idParam('tenantId')),
  validate(z.object({
    monthlyRent: z.number({ message: 'Rent must be a number.' }).min(0, 'Rent cannot be below 0.').max(1000000, 'That rent is too large.').optional(),
    dueDay: z.number({ message: 'Choose a day.' }).int('Choose a whole day.').min(1, 'Choose a day from 1 to 28.').max(28, 'Choose a day from 1 to 28.').optional(),
  }).strict().refine((b) => b.monthlyRent !== undefined || b.dueDay !== undefined, { message: 'Change the rent or the day.' })),
  handle((req) => saveTenantRentPlan({ user: req.user, tenantId: req.params.tenantId, ...req.body }), { message: 'Rent plan saved.' })
)

router.post(
  '/plans',
  protect,
  validate(createRentPlanSchema),
  createRentPlan
)

router.post(
  '/dues/generate',
  protect,
  validate(generateMonthlyDuesSchema),
  generateMonthlyDues
)

router.get(
  '/plans',
  protect,
  getRentPlans
)

router.post(
  '/plans/:rentPlanId/due',
  protect,
  validateParams(rentPlanIdParamSchema),
  validate(generateRentDueSchema),
  generateRentDue
)

// --------------------------------------------------
// TENANT RENT PAYMENT INFO
// --------------------------------------------------

router.get(
  '/dues/:rentDueId/payment-info',
  protect,
  validateParams(
    rentDueIdParamSchema
  ),
  getTenantRentPaymentInfo
)

// Rent reminders by hand: who owes, and send to up to 25 of them.
router.get('/reminders', protect, validateQuery(z.object({ propertyId: objectId.optional() }).strict()), handle((req) => listToRemind({ user: req.user, ...req.validatedQuery })))
router.post('/reminders', protect, validate(z.object({
  tenantIds: z.array(objectId).min(1, 'Choose who to remind.').max(MAX_BY_HAND, `Choose at most ${MAX_BY_HAND} at a time.`),
}).strict()), handle((req) => sendByHand({ user: req.user, tenantIds: req.body.tenantIds })))

// The Rent page: 50 bills at a time, with search and totals over all of them.
router.get('/dues/page', protect, validateQuery(z.object({
  page: z.coerce.number().int().min(1).max(10000).optional(),
  status: z.enum(['PENDING', 'PARTIAL', 'PAID', 'OVERDUE', 'CANCELLED']).optional(),
  propertyId: objectId.optional(),
  search: z.string().trim().max(60).optional(),
}).strict()), handle((req) => rentPage({ user: req.user, ...req.validatedQuery })))

// Rent and security one resident still has to pay.
router.get('/pending/:tenantId', protect, validateParams(idParam('tenantId')), handle((req) => tenantPending({ user: req.user, tenantId: req.params.tenantId })))

router.get('/dues/:rentDueId', protect, validateParams(rentDueIdParamSchema), handle(
  async (req) => ({ due: await oneDue({ user: req.user, dueId: req.params.rentDueId }) })
))

router.get(
  '/dues',
  protect,
  getRentDues
)

export default router