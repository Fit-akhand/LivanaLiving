import express from 'express'
import { z } from 'zod'
import { handle, objectId } from '../../utils/http.js'
import { getDashboardHome } from './dashboardHomeService.js'

import {
  getOverview,
} from './dashboardController.js'

import {
  protect,
} from '../../middlewares/authMiddleware.js'

import {
  validateQuery,
} from '../../middlewares/validateMiddleware.js'

import {
  dashboardQuerySchema,
} from './dashboardValidator.js'

const router = express.Router()

// The home screen of the owner and managers.
router.get(
  '/home',
  protect,
  validateQuery(z.object({
    propertyId: objectId.optional(),
    month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Choose a month.').optional(),
  })),
  handle((req) => getDashboardHome({ user: req.user, ...req.validatedQuery }))
)

router.get(
  '/overview',
  protect,
  validateQuery(dashboardQuerySchema),
  getOverview
)

export default router