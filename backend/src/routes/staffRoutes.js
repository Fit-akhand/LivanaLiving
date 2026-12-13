import express from 'express'

import {
  getStaffList,
  getStaffDetails,
  updateStaffDetails,
  updateStaffStatus,
} from '../controllers/staffController.js'

import { protect } from '../middlewares/authMiddleware.js'

import {
  validate,
  validateParams,
  validateQuery,
} from '../middlewares/validateMiddleware.js'

import {
  staffIdParamSchema,
  updateStaffSchema,
  staffStatusSchema,
  staffListQuerySchema,
} from '../validators/staffValidator.js'
import { rateLimit, MINUTE } from '../middlewares/rateLimit.js'

const router =
  express.Router()

// Only two kinds of team member are used: managers (who sign in) and employees (on the payroll, no sign-in).
// Existing staff accounts are left as they are, but no new staff sign-in is made, re-invited or switched on.
export const STAFF_RETIRED_MESSAGE = 'Staff sign-ins are no longer used. Add the person as an employee, or as a manager if they need to sign in.'
const retired = (_req, res) => res.status(410).json({ success: false, message: STAFF_RETIRED_MESSAGE })
const noReactivation = (req, res, next) => (String(req.body?.status || '').toUpperCase() === 'ACTIVE' ? retired(req, res) : next())

// Public links: limited per network so invitation tokens cannot be guessed at speed.
const activationLimit = rateLimit({ name: 'activate-ip', windowMs: 15 * MINUTE, max: 20 })


/*
|--------------------------------------------------------------------------
| Public invitation routes
|--------------------------------------------------------------------------
*/

router.get(
  '/invitations/:token',
  activationLimit,
  retired
)

router.post(
  '/invitations/activate',
  activationLimit,
  retired
)


/*
|--------------------------------------------------------------------------
| Protected staff management routes
|--------------------------------------------------------------------------
*/

router.use(protect)


router.post(
  '/',
  retired
)


router.get(
  '/',
  validateQuery(
    staffListQuerySchema
  ),
  getStaffList
)


router.get(
  '/:staffId',
  validateParams(
    staffIdParamSchema
  ),
  getStaffDetails
)


router.patch(
  '/:staffId',
  validateParams(
    staffIdParamSchema
  ),
  validate(updateStaffSchema),
  updateStaffDetails
)


// Invite again: the old password and sign-ins stop, and a new link lets them choose a new password.
router.post(
  '/:staffId/reinvite',
  retired
)

router.patch(
  '/:staffId/status',
  validateParams(
    staffIdParamSchema
  ),
  noReactivation,
  validate(staffStatusSchema),
  updateStaffStatus
)


export default router