import express from 'express'
import { z } from 'zod'
import { handle, objectId } from '../../utils/http.js'
import { getSummaryReport } from './summaryReportService.js'

import {
  occupancyReport,
  rentReport,
  paymentReport,
  expenseReport,
  complaintReport,
  tenantReport,
  bookingReport,
} from './reportController.js'

import {
  protect,
} from '../../middlewares/authMiddleware.js'

import {
  validateQuery,
} from '../../middlewares/validateMiddleware.js'

import {
  reportQuerySchema,
} from './reportValidator.js'

const router = express.Router()

// The reports screen: rent status, papers, agreements, money, complaints and leads in one answer.
router.get('/summary', protect, validateQuery(z.object({
  propertyId: objectId.optional(),
  month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Choose a month.').optional(),
})), handle((req) => getSummaryReport({ user: req.user, ...req.validatedQuery })))

router.get(
  '/occupancy',
  protect,
  validateQuery(reportQuerySchema),
  occupancyReport
)

router.get(
  '/rent',
  protect,
  validateQuery(reportQuerySchema),
  rentReport
)

router.get(
  '/payments',
  protect,
  validateQuery(reportQuerySchema),
  paymentReport
)

router.get(
  '/expenses',
  protect,
  validateQuery(reportQuerySchema),
  expenseReport
)

router.get(
  '/complaints',
  protect,
  validateQuery(reportQuerySchema),
  complaintReport
)

router.get(
  '/tenants',
  protect,
  validateQuery(reportQuerySchema),
  tenantReport
)

router.get(
  '/bookings',
  protect,
  validateQuery(reportQuerySchema),
  bookingReport
)

export default router