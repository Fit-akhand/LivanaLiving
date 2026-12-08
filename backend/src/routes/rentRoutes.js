import express from 'express'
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
import { handle, idParam } from '../utils/http.js'
import { saveTenantRentPlan } from '../services/rentPlanEditService.js'

import {
  validate,
  validateParams,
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

router.get(
  '/dues',
  protect,
  getRentDues
)

export default router