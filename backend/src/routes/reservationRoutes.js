import express from 'express'
import { z } from 'zod'

import { protect } from '../middlewares/authMiddleware.js'
import { validate, validateParams, validateQuery } from '../middlewares/validateMiddleware.js'
import { handle, idParam, objectId } from '../utils/http.js'
import { sendKycFile } from '../services/kycStorage.js'
import { approveReservation, findReservationProof, listReservations, rejectReservation } from '../services/reservationService.js'

// Online reservation requests, for the people who check the money and give the bed.
const router = express.Router()
router.use(protect)

const rupees = z.coerce.number().int('Use whole rupees.').min(0).max(10_000_000)

router.get('/', validateQuery(z.object({
  propertyId: objectId.optional(),
  status: z.enum(['WAITING', 'APPROVED', 'REJECTED', 'ALL']).default('WAITING'),
})), handle((req) => listReservations({ user: req.user, ...req.validatedQuery })))

router.get('/:id/proof', validateParams(idParam()), async (req, res, next) => {
  try {
    await sendKycFile(res, await findReservationProof({ user: req.user, id: req.params.id }))
  } catch (error) {
    next(error)
  }
})

router.post('/:id/approve', validateParams(idParam()), validate(z.object({
  // The person approving states that they have seen the money.
  received: z.literal(true, { message: 'Check your bank first, then tick the box.' }),
  bedId: objectId,
  moveInDate: z.coerce.date({ message: 'Enter a valid date.' }),
  monthlyRent: rupees.optional(),
  depositAmount: rupees.optional(),
}).strict()), handle((req) => approveReservation({ user: req.user, id: req.params.id, data: req.body }), { message: 'Approved. The bed is now held.' }))

router.post('/:id/reject', validateParams(idParam()), validate(z.object({
  reason: z.string().trim().min(3, 'Say why, so that they understand.').max(300),
}).strict()), handle((req) => rejectReservation({ user: req.user, id: req.params.id, reason: req.body.reason }), { message: 'Request rejected.' }))

export default router
