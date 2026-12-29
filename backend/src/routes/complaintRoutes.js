import express from 'express'

import {
  createComplaint,
  getComplaints,
  getComplaintById,
  updateComplaint,
  deleteComplaint,
  assignComplaint,
  getAssignees,
  changeComplaintStatus,
} from '../controllers/complaintController.js'

import { addMessage, answerComplaint, complaintPage, findComplaintPhoto } from '../services/complaintService.js'
import { sendKycFile } from '../services/kycStorage.js'
import { kycUpload } from '../middlewares/kycUpload.js'
import { rateLimit, HOUR } from '../middlewares/rateLimit.js'
import { handle, objectId } from '../utils/http.js'
import { protect } from '../middlewares/authMiddleware.js'

import {
  validate,
  validateParams,
  validateQuery,
} from '../middlewares/validateMiddleware.js'

import {
  createComplaintSchema,
  updateComplaintSchema,
  complaintIdParamSchema,
  complaintListQuerySchema,
  assignComplaintSchema,
  changeComplaintStatusSchema,
  complaintPageQuerySchema,
  answerComplaintSchema,
} from '../validators/complaintValidator.js'

const router = express.Router()

/*
|--------------------------------------------------------------------------
| Complaints
|--------------------------------------------------------------------------
*/

// Create
router.post(
  '/',
  protect,
  validate(createComplaintSchema),
  createComplaint
)

// List
router.get(
  '/',
  protect,
  validateQuery(complaintListQuerySchema),
  getComplaints
)

// One tab of the Complaints page. Before '/:complaintId' so "page" is not read as an id.
router.get('/page', protect, validateQuery(complaintPageQuerySchema), handle((req) => complaintPage({ user: req.user, ...req.validatedQuery })))

// Get one
router.get(
  '/:complaintId',
  protect,
  validateParams(complaintIdParamSchema),
  getComplaintById
)

// Who this complaint can be assigned to
router.get(
  '/:complaintId/assignees',
  protect,
  validateParams(complaintIdParamSchema),
  getAssignees
)

// Update
router.patch(
  '/:complaintId',
  protect,
  validateParams(complaintIdParamSchema),
  validate(updateComplaintSchema),
  updateComplaint
)

// Assign
router.post(
  '/:complaintId/assign',
  protect,
  validateParams(complaintIdParamSchema),
  validate(assignComplaintSchema),
  assignComplaint
)

// change status
router.post(
  '/:complaintId/status',
  protect,
  validateParams(complaintIdParamSchema),
  validate(changeComplaintStatusSchema),
  changeComplaintStatus
)

// A message, a photo, or both
const messageLimit = rateLimit({ name: 'complaint-message', windowMs: HOUR, max: 60, key: (req) => String(req.user?._id || req.ip) })
router.post('/:complaintId/messages', protect, messageLimit, validateParams(complaintIdParamSchema), kycUpload,
  handle((req) => addMessage({ user: req.user, complaintId: req.params.complaintId, text: req.body?.text, file: req.file }), { status: 201, message: 'Sent.' }))

router.get('/:complaintId/photos/:eventId', protect, async (req, res, next) => {
  try {
    const [complaintId, eventId] = [objectId.parse(req.params.complaintId), objectId.parse(req.params.eventId)]
    await sendKycFile(res, await findComplaintPhoto({ user: req.user, complaintId, eventId }))
  } catch (error) {
    next(error)
  }
})

// The resident says whether it is fixed
router.post('/:complaintId/answer', protect, validateParams(complaintIdParamSchema), validate(answerComplaintSchema),
  handle((req) => answerComplaint({ user: req.user, complaintId: req.params.complaintId, ...req.body }), { message: 'Thank you.' }))

// Delete
router.delete(
  '/:complaintId',
  protect,
  validateParams(complaintIdParamSchema),
  deleteComplaint
)

export default router