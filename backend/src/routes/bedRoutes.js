import express from 'express'

import {
  createBed,
  getBedsByRoom,
  getBedsByProperty,
  getBedById,
  updateBed,
  deactivateBed,
} from '../controllers/bedController.js'

import { protect } from '../middlewares/authMiddleware.js'

import {
  validate,
  validateParams,
  validateQuery,
} from '../middlewares/validateMiddleware.js'

import {
  roomIdParamSchema,
  bedIdParamSchema,
  createBedSchema,
  updateBedSchema,
  bedListQuerySchema,
  propertyBedsQuerySchema,
} from '../validators/bedValidator.js'

import { z } from 'zod'
import { handle, objectId } from '../utils/http.js'
import { deleteBed } from '../services/inventoryDeleteService.js'
import { addMissingBeds } from '../services/bedFillService.js'

const router = express.Router()

router.get(
  '/',
  protect,
  validateQuery(propertyBedsQuerySchema),
  getBedsByProperty
)

// -----------------------------------------------
// GET BEDS OF ROOM
// -----------------------------------------------

// Adds the beds a room is missing, up to its capacity.
router.post('/room/:roomId/fill', protect, validateParams(roomIdParamSchema), handle((req) => addMissingBeds({ user: req.user, roomId: req.params.roomId }), { status: 201, message: 'Missing beds added.' }))

router.get(
  '/room/:roomId',
  protect,
  validateParams(roomIdParamSchema),
  validateQuery(
    bedListQuerySchema
  ),
  getBedsByRoom
)

// -----------------------------------------------
// CREATE BED
// -----------------------------------------------

router.post(
  '/room/:roomId',
  protect,
  validateParams(roomIdParamSchema),
  validate(createBedSchema),
  createBed
)

// -----------------------------------------------
// GET BED BY ID
// -----------------------------------------------

router.get(
  '/:bedId',
  protect,
  validateParams(bedIdParamSchema),
  getBedById
)

// -----------------------------------------------
// UPDATE BED
// -----------------------------------------------

router.put(
  '/:bedId',
  protect,
  validateParams(bedIdParamSchema),
  validate(updateBedSchema),
  updateBed
)

// -----------------------------------------------
// DELETE BED (erased, or hidden for good when it has past records)
// -----------------------------------------------

router.delete('/:bedId/permanent', protect, validateParams(z.object({ bedId: objectId })), handle(
  (req) => deleteBed({ user: req.user, bedId: req.params.bedId }),
  { message: 'Bed deleted.' }
))

// -----------------------------------------------
// DEACTIVATE BED
// -----------------------------------------------

router.delete(
  '/:bedId',
  protect,
  validateParams(bedIdParamSchema),
  deactivateBed
)

export default router