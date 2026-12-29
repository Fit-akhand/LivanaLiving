import express from 'express'
import { z } from 'zod'

import { protect } from '../middlewares/authMiddleware.js'
import { authorizeRoles } from '../middlewares/roleMiddleware.js'
import { validate, validateParams } from '../middlewares/validateMiddleware.js'
import { handle } from '../utils/http.js'
import { getMyTenancy, giveMyNotice, withdrawMyNotice } from '../services/residentService.js'
import { getResidentDashboard } from '../services/residentDashboardService.js'
import { getMenuForResident } from '../services/foodMenuService.js'
import { myMeals, saveMyMeals } from '../services/mealCountService.js'
import { MENU_MEALS } from '../models/FoodMenu.js'
import { tenantForUser } from '../services/access.js'
import { residentDocsRouter } from './residentDocsRouter.js'
import { cancelMine, decideMine, inviteGuest, listMyPasses } from '../services/guestPassService.js'
import { decisionSchema, visitSchema } from './guestPassRoutes.js'
import { myAdvances } from '../services/advanceService.js'
import { kycUpload } from '../middlewares/kycUpload.js'
import { rateLimit, HOUR } from '../middlewares/rateLimit.js'
import { findProfilePicture, profilePictureInfo, saveProfilePicture } from '../services/profilePictureService.js'
import { sendKycFile } from '../services/kycStorage.js'
import { askExtension, myExtension, withdrawExtension } from '../services/extensionService.js'
import { applySecurityAdjust, getMySecurityAdjust, withdrawSecurityAdjust } from '../services/securityAdjustService.js'
import { idParam } from '../utils/http.js'
import { askDeletion, myDeletion, withdrawDeletion } from '../services/accountDeletionService.js'

// Self-service for signed-in residents. Everything here works on the resident's own record only.
const router = express.Router()
router.use(protect, authorizeRoles('TENANT'))

router.get('/tenancy', handle((req) => getMyTenancy(req.user)))

router.get('/dashboard', handle((req) => getResidentDashboard(req.user)))

router.post(
  '/notice',
  validate(z.object({
    expectedMoveOutDate: z.coerce.date({ message: 'Choose your move-out date.' }),
    reason: z.string({ message: 'Enter a reason for moving out.' }).trim().min(5, 'Enter a reason (at least 5 characters).').max(300, 'Keep the reason under 300 characters.'),
  }).strict()),
  handle((req) => giveMyNotice(req.user, req.body), { message: 'Your notice has been sent to the management.' })
)

router.post('/notice/withdraw', handle((req) => withdrawMyNotice(req.user), { message: 'Your notice has been withdrawn.' }))

// Applying to adjust the security deposit during the notice period.
router.get('/security-adjust', handle((req) => getMySecurityAdjust(req.user)))
router.post(
  '/security-adjust',
  validate(z.object({ note: z.string().trim().max(300).optional() }).strict()),
  handle((req) => applySecurityAdjust(req.user, req.body), { status: 201, message: 'Your security adjustment request has been sent.' })
)
router.post(
  '/security-adjust/:id/withdraw',
  validateParams(idParam()),
  handle((req) => withdrawSecurityAdjust(req.user, req.params.id), { message: 'Request withdrawn.' })
)

// Asking to have the account deleted.
router.get('/account-deletion', handle((req) => myDeletion(req.user)))
router.post('/account-deletion', validate(z.object({ note: z.string().trim().max(300).optional() }).strict()),
  handle((req) => askDeletion(req.user, req.body), { status: 201, message: 'Your request has been sent to the owner.' }))
router.delete('/account-deletion', handle((req) => withdrawDeletion(req.user), { message: 'Request taken back.' }))

// Meals the resident will not eat in the coming days.
router.get('/meals', handle((req) => myMeals(req.user)))
router.put('/meals', validate(z.object({
  day: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Choose a day.'),
  skip: z.array(z.enum(MENU_MEALS)).max(4),
}).strict()), handle((req) => saveMyMeals(req.user, req.body), { message: 'Saved.' }))
router.get('/food-menu', handle((req) => getMenuForResident(req.user)))

// Guests: approve or decline requests, and invite your own guests.
router.get('/advances', handle((req) => myAdvances(req.user)))

// Asking to stay longer.
router.get('/extension', handle((req) => myExtension(req.user)))
router.post('/extension', validate(z.object({
  months: z.number().int('Enter whole months.').min(1, 'Enter the number of months.').max(60, 'At most 60 months.'),
  note: z.string().trim().max(200).optional(),
}).strict()), handle((req) => askExtension(req.user, req.body), { status: 201, message: 'Your request has been sent.' }))
router.delete('/extension', handle((req) => withdrawExtension(req.user), { message: 'Request taken back.' }))

// The resident's own picture: they may add it and change it.
const pictureLimit = rateLimit({ name: 'resident-picture', windowMs: HOUR, max: 20, key: (req) => String(req.user?._id || req.ip) })
router.get('/profile-picture', handle((req) => profilePictureInfo(req.user)))
router.get('/profile-picture/file', async (req, res, next) => {
  try {
    await sendKycFile(res, await findProfilePicture(req.user))
  } catch (error) {
    next(error)
  }
})
router.post('/profile-picture', pictureLimit, kycUpload, handle((req) => saveProfilePicture(req.user, req.file), { status: 201, message: 'Picture saved.' }))

router.get('/guests', handle((req) => listMyPasses(req.user)))
router.post('/guests', validate(visitSchema), handle((req) => inviteGuest(req.user, req.body), { status: 201, message: 'Guest pass created.' }))
router.post('/guests/:id/decision', validateParams(idParam()), validate(decisionSchema), handle((req) => decideMine(req.user, req.params.id, req.body), { message: 'Saved.' }))
router.post('/guests/:id/cancel', validateParams(idParam()), handle((req) => cancelMine(req.user, req.params.id), { message: 'Pass cancelled.' }))

// Resident form, ID upload and documents to sign, for signed-in residents.
router.use(residentDocsRouter({ resolveTenant: (req) => tenantForUser(req.user), verifiedBy: 'LOGIN' }))

export default router
