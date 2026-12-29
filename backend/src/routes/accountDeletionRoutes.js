import express from 'express'
import { z } from 'zod'

import { protect } from '../middlewares/authMiddleware.js'
import { authorizeRoles } from '../middlewares/roleMiddleware.js'
import { validate, validateParams } from '../middlewares/validateMiddleware.js'
import { handle, idParam } from '../utils/http.js'
import { approveDeletion, declineDeletion, listDeletions } from '../services/accountDeletionService.js'

// The owner answers residents who asked to have their account deleted.
const router = express.Router()
router.use(protect, authorizeRoles('BUSINESS_OWNER', 'LANDLORD'))

router.get('/', handle((req) => listDeletions({ user: req.user })))
router.post('/:id/approve', validateParams(idParam()), validate(z.object({ removeIdPapers: z.boolean().optional() }).strict()),
  handle((req) => approveDeletion({ user: req.user, requestId: req.params.id, ...req.body }), { message: 'Account deleted.' }))
router.post('/:id/decline', validateParams(idParam()), validate(z.object({
  reason: z.string({ message: 'Give a reason.' }).trim().min(3, 'Give a reason (at least 3 characters).').max(300, 'Keep the reason under 300 characters.'),
}).strict()), handle((req) => declineDeletion({ user: req.user, requestId: req.params.id, reason: req.body.reason }), { message: 'Declined. The resident has been told.' }))

export default router
