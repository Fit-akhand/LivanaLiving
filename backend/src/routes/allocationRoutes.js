import express from 'express'

import {
  createAllocation,
  getAllocations,
  getAllocationById,
  endAllocation,
} from '../controllers/allocationController.js'

import { z } from 'zod'
import { protect } from '../middlewares/authMiddleware.js'
import { handle, idParam, objectId } from '../utils/http.js'
import { shiftAllocation } from '../services/allocationService.js'
import { addExistingResident, saveExistingPaymentProof } from '../services/existingResidentService.js'
import { kycUpload } from '../middlewares/kycUpload.js'

import {
  validate,
  validateParams,
} from '../middlewares/validateMiddleware.js'

import {
  createAllocationSchema,
  allocationIdParamSchema,
  endAllocationSchema,
  addExistingResidentSchema,
} from '../validators/allocationValidator.js'

const router = express.Router()

router.post(
  '/',
  protect,
  validate(createAllocationSchema),
  createAllocation
)

// Add a resident who already lives in the building directly from a vacant bed on the room map.
router.post(
  '/existing',
  protect,
  validate(addExistingResidentSchema),
  handle((req) => addExistingResident({ user: req.user, data: req.body }), {
    status: 201,
    message: 'Resident added.',
  })
)

router.post(
  '/existing/payments/:id/proof',
  protect,
  validateParams(idParam()),
  kycUpload,
  handle((req) => saveExistingPaymentProof({ user: req.user, paymentId: req.params.id, file: req.file }), {
    status: 201,
    message: 'Rent payment proof saved.',
  })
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