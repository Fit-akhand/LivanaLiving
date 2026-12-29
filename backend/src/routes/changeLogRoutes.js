import express from 'express'
import { z } from 'zod'

import { protect } from '../middlewares/authMiddleware.js'
import { validateQuery } from '../middlewares/validateMiddleware.js'
import { handle, objectId } from '../utils/http.js'
import { listChanges } from '../services/changeLogService.js'
import { listProblems } from '../services/problemService.js'

const router = express.Router()
router.use(protect)

router.get('/', validateQuery(z.object({
  area: z.enum(['RESIDENTS', 'RENT', 'PRICES', 'PAYMENT_DETAILS', 'ACCESS', 'SALARY', 'TENANT', 'ROOM', 'SECURITY', 'PRICE', 'OTHER']).optional(),
  propertyId: objectId.optional(),
  limit: z.coerce.number().int().min(1).max(300).optional(),
}).strict()), handle((req) => listChanges({ user: req.user, ...req.validatedQuery })))

// Server failures of the last 30 days, found by the code a person saw.
router.get('/problems', handle((req) => listProblems({ user: req.user })))

export default router
