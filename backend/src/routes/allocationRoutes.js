import express from 'express'

import {
  createAllocation,
  getAllocations,
  getAllocationById,
  endAllocation,
} from '../controllers/allocationController.js'

import { z } from 'zod'
import { protect } from '../middlewares/authMiddleware.js'
import { handle, objectId } from '../utils/http.js'
import { shiftAllocation } from '../services/allocationService.js'

import {
  validate,
  validateParams,
} from '../middlewares/validateMiddleware.js'

import {
  createAllocationSchema,
  allocationIdParamSchema,
  endAllocationSchema,
} from '../validators/allocationValidator.js'

const router = express.Router()

router.post(
  '/',
  protect,
  validate(createAllocationSchema),
  createAllocation
)

// Move a resident to another bed or room in the same property.
router.post(
  '/shift',
  protect,
  validate(z.object({ tenantId: objectId, toBedId: objectId, note: z.string().trim().max(200).optional() }).strict()),
  handle((req) => shiftAllocation({ user: req.user, ...req.body }), { message: 'Resident moved.' })
)

router.get(
  '/',
  protect,
  getAllocations
)

router.get(
  '/:allocationId',
  protect,
  validateParams(allocationIdParamSchema),
  getAllocationById
)

router.post(
  '/:allocationId/end',
  protect,
  validateParams(allocationIdParamSchema),
  validate(endAllocationSchema),
  endAllocation
)

export default router