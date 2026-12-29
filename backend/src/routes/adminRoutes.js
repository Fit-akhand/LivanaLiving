import express from 'express'
import { z } from 'zod'
import { protect } from '../middlewares/authMiddleware.js'
import { notFoundHandler } from '../middlewares/errorMiddleware.js'
import { validate } from '../middlewares/validateMiddleware.js'
import { MODES } from '../models/AppControl.js'
import { changeControl, controlPage } from '../services/appControlService.js'
import { isGatewayEnabled } from '../services/gatewayService.js'
import { handle } from '../utils/http.js'

const router = express.Router()
// Everyone else, the owner too, is told that there is nothing here.
router.use(protect, (req, res, next) => (req.user.role === 'PLATFORM_ADMIN' ? next() : notFoundHandler(req, res)))

const reason = z.string().trim().max(300).optional()
router.get('/control', handle(async () => ({ ...(await controlPage()), gateway: isGatewayEnabled() })))
router.post('/control', validate(z.discriminatedUnion('what', [
  z.object({ what: z.literal('mode'), to: z.enum(MODES), reason }).strict(),
  z.object({ what: z.literal('bookings'), to: z.boolean(), reason }).strict(),
  z.object({ what: z.literal('onlinePayments'), to: z.boolean(), reason }).strict(),
])), handle(async (req) => ({ ...(await changeControl({ user: req.user, ...req.body, reason: req.body.reason || null })), gateway: isGatewayEnabled() })))

export default router
