import express from 'express'
import { z } from 'zod'

import { protect } from '../middlewares/authMiddleware.js'
import { kycUpload } from '../middlewares/kycUpload.js'
import { validate, validateParams } from '../middlewares/validateMiddleware.js'
import { CONDITIONS } from '../models/RoomList.js'
import { sendKycFile } from '../services/kycStorage.js'
import { addRoomPhoto, findRoomPhoto, getRoomLists, saveRoomList } from '../services/roomListService.js'
import { handle, idParam, objectId } from '../utils/http.js'

// What is in a resident's room at move-in ("in") and at leaving ("out").
const router = express.Router()
router.use(protect)

const kind = z.string().toUpperCase().pipe(z.enum(['IN', 'OUT']))
const one = z.object({ tenantId: objectId, kind })
const photo = one.extend({ itemId: objectId })
const body = z.object({
  items: z.array(z.object({
    _id: objectId.optional(),
    name: z.string().trim().min(2, 'Enter the name of the thing.').max(60),
    count: z.number().int('Enter a whole number.').min(0).max(50),
    condition: z.enum(CONDITIONS),
    note: z.string().trim().max(200).optional().default(''),
    own: z.boolean().optional().default(false),
    charge: z.number().int('Enter whole rupees.').min(0).max(1_000_000).optional().default(0),
  }).strict()).min(1, 'Add at least one thing.').max(40),
  revision: z.number().int().min(0).optional(),
  send: z.boolean().optional(),
}).strict()

router.get('/:tenantId', validateParams(idParam('tenantId')), handle((req) => getRoomLists({ user: req.user, tenantId: req.params.tenantId })))
router.put('/:tenantId/:kind', validateParams(one), validate(body), handle((req) => saveRoomList({ user: req.user, ...req.params, ...req.body }), { message: 'Room list saved.' }))
router.post('/:tenantId/:kind/items/:itemId/photo', validateParams(photo), kycUpload, handle((req) => addRoomPhoto({ user: req.user, ...req.params, file: req.file }), { status: 201, message: 'Photo saved.' }))
router.get('/:tenantId/:kind/items/:itemId/photo', validateParams(photo), async (req, res, next) => {
  try {
    await sendKycFile(res, await findRoomPhoto({ user: req.user, ...req.params }))
  } catch (error) {
    next(error)
  }
})

export default router
