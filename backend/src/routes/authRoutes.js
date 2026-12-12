import express from 'express'
import { z } from 'zod'

import {
  setupOwner,
  verifyOwnerSetup,
  login,
  demoLogin,
  demoStatus,
  getMe,
  logout,
  refresh,
  ownerTest,
  forgotPassword,
  resetPassword,
  updateMe,
  getOrganization,
  updateOrganization,
  myPhotoInfo,
  myPhotoFile,
  saveMyPhoto,
  removeMyPhoto,
} from '../controllers/authController.js'
import { kycUpload } from '../middlewares/kycUpload.js'

import { validate } from '../middlewares/validateMiddleware.js'
import { protect } from '../middlewares/authMiddleware.js'
import { authorizeRoles } from '../middlewares/roleMiddleware.js'
import { rateLimit, byIp, byBodyField, MINUTE, HOUR } from '../middlewares/rateLimit.js'

import {
  setupOwnerSchema,
  verifyOwnerSetupSchema,
  loginSchema,
  demoLoginSchema,
  forgotPasswordSchema,
  resetPasswordSchema,
} from '../validators/authValidator.js'

const router = express.Router()

// Limits per network (IP address) and, where it helps, per account. Sign-in itself has no waiting time
// (the owner asked for that), so strong passwords matter.
// Everyone behind one hostel connection shares an address, so this is generous.
const refreshLimit = rateLimit({ name: 'refresh-ip', windowMs: 15 * MINUTE, max: 900 })
const demoLimit = rateLimit({ name: 'demo-ip', windowMs: 15 * MINUTE, max: 40 })
const setupLimit = rateLimit({ name: 'setup-ip', windowMs: HOUR, max: 10 })
const forgotIpLimit = rateLimit({ name: 'forgot-ip', windowMs: HOUR, max: 10 })
const forgotEmailLimit = rateLimit({
  name: 'forgot-email',
  windowMs: HOUR,
  max: 3,
  key: byBodyField('email'),
  message: 'A reset link was already sent to this email recently. Please check your inbox and spam folder, or try again in an hour.',
})
const photoLimit = rateLimit({ name: 'my-photo', windowMs: HOUR, max: 30, key: (req) => String(req.user?._id || req.ip) })
const resetLimit = rateLimit({ name: 'reset-ip', windowMs: 15 * MINUTE, max: 10, key: byIp })

router.post(
  '/setup-owner',
  setupLimit,
  validate(setupOwnerSchema),
  setupOwner
)

router.post(
  '/verify-setup',
  setupLimit,
  validate(verifyOwnerSetupSchema),
  verifyOwnerSetup
)

router.post(
  '/login',
  validate(loginSchema),
  login
)

router.get('/demo', demoStatus)

router.post(
  '/demo',
  demoLimit,
  validate(demoLoginSchema),
  demoLogin
)

router.post(
  '/forgot-password',
  forgotIpLimit,
  validate(forgotPasswordSchema),
  forgotEmailLimit,
  forgotPassword
)

router.post(
  '/reset-password',
  resetLimit,
  validate(resetPasswordSchema),
  resetPassword
)

router.get('/me', protect, getMe)

const updateMeSchema = z
  .object({
    name: z.string().trim().min(2, 'Enter your name.').max(100, 'The name is too long.').optional(),
    phone: z
      .string()
      .trim()
      .transform((v) => v.replace(/[\s-]/g, ''))
      .refine((v) => /^\+?[0-9]{10,15}$/.test(v), 'Enter a valid 10 to 15 digit mobile number.')
      .optional(),
    email: z
      .union([
        z.string().trim().email('Enter a valid email address.').transform((v) => v.toLowerCase()),
        z.literal(''),
      ])
      .optional(),
  })
  .strict()
  .refine((data) => data.name !== undefined || data.phone !== undefined || data.email !== undefined, {
    message: 'Provide at least one profile field to update.',
  })

// Any signed-in person: change their own name, email, mobile number and picture. Never their role.
router.patch('/me', protect, validate(updateMeSchema), updateMe)

const updateOrgSchema = z
  .object({
    name: z.string().trim().min(2, 'Enter the organization name.').max(150).optional(),
    email: z
      .union([
        z.string().trim().email('Enter a valid email address.').transform((v) => v.toLowerCase()),
        z.literal(''),
      ])
      .optional(),
    phone: z
      .union([
        z
          .string()
          .trim()
          .transform((v) => v.replace(/[\s-]/g, ''))
          .refine((v) => /^\+?[0-9]{10,15}$/.test(v), 'Enter a valid 10 to 15 digit mobile number.'),
        z.literal(''),
      ])
      .optional(),
  })
  .strict()

router.get('/organization', protect, authorizeRoles('BUSINESS_OWNER'), getOrganization)
router.patch('/organization', protect, authorizeRoles('BUSINESS_OWNER'), validate(updateOrgSchema), updateOrganization)
router.get('/me/photo/info', protect, myPhotoInfo)
router.get('/me/photo', protect, myPhotoFile)
router.post('/me/photo', protect, photoLimit, kycUpload, saveMyPhoto)
router.delete('/me/photo', protect, removeMyPhoto)

router.post('/refresh', refreshLimit, refresh)

// Signing out works even when the access token has run out.
router.post('/logout', logout)

router.get(
  '/owner-test',
  protect,
  authorizeRoles('BUSINESS_OWNER'),
  ownerTest
)


export default router