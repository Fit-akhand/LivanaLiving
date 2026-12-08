import express from 'express'
import { z } from 'zod'
import { addFloor, getRoomMap, removeFloor } from '../services/roomMapService.js'
import { handle, objectId } from '../utils/http.js'
import { deleteRoom } from '../services/inventoryDeleteService.js'

import {
  createRoom,
  getRooms,
  getRoomById,
  updateRoom,
  deactivateRoom,
} from '../controllers/roomController.js'

import { protect } from '../middlewares/authMiddleware.js'

import {
  validate,
  validateParams,
  validateQuery,
} from '../middlewares/validateMiddleware.js'

import {
  createRoomSchema,
  roomIdParamSchema,
  updateRoomSchema,
  roomListQuerySchema,
} from '../validators/roomValidator.js'

const router = express.Router()

router.post(
  '/',
  protect,
  validate(createRoomSchema),
  createRoom
)

router.get(
  '/',
  protect,
  validateQuery(roomListQuerySchema),
  getRooms
)

const floorNumber = z.coerce.number().int().min(0).max(100)

router.post('/floors', protect, validate(z.object({ propertyId: objectId, floor: floorNumber }).strict()), handle(
  (req) => addFloor({ user: req.user, ...req.body }),
  { status: 201, message: 'Floor added.' }
))

router.delete('/floors/:propertyId/:floor', protect, validateParams(z.object({ propertyId: objectId, floor: floorNumber })), handle(
  (req) => removeFloor({ user: req.user, propertyId: req.params.propertyId, floor: Number(req.params.floor) }),
  { message: 'Floor removed.' }
))

// Every room and bed floor by floor. Declared before '/:roomId' so "map" is not read as an id.
router.get('/map', protect, validateQuery(z.object({ propertyId: objectId.optional() })), handle((req) => getRoomMap({ user: req.user, ...req.validatedQuery })))

router.get(
  '/:roomId',
  protect,
  validateParams(roomIdParamSchema),
  getRoomById
)

router.put(
  '/:roomId',
  protect,
  validateParams(roomIdParamSchema),
  validate(updateRoomSchema),
  updateRoom
)

// Erases a room, or hides it for good when it has past records. DELETE '/:roomId' only deactivates.
router.delete('/:roomId/permanent', protect, validateParams(z.object({ roomId: objectId })), handle(
  (req) => deleteRoom({ user: req.user, roomId: req.params.roomId }),
  { message: 'Room deleted.' }
))

router.delete(
  '/:roomId',
  protect,
  validateParams(roomIdParamSchema),
  deactivateRoom
)

export default router