import express from 'express'
import { z } from 'zod'

import { protect } from '../middlewares/authMiddleware.js'
import { validate, validateParams } from '../middlewares/validateMiddleware.js'
import { handle, idParam, objectId } from '../utils/http.js'
import { clearViewCookie, setViewCookie } from '../utils/authCookies.js'
import { createError } from '../services/access.js'
import { getAccess, setAccess, startView, VIEW_MS, viewOptions } from '../services/supportService.js'

const router = express.Router()
router.use(protect)

// For the maintenance login: whose screens to look at.
router.get('/view', handle((req) => viewOptions(req)))
router.post('/view', validate(z.object({ userId: objectId }).strict()), handle(async (req, res) => {
  setViewCookie(res, await startView(req, req.body.userId), VIEW_MS)
  return { viewing: true }
}))
router.delete('/view', handle((_req, res) => {
  clearViewCookie(res)
  return { viewing: false }
}))

// For the owner: who has maintenance access, what they did, and an off switch.
const ownerOnly = (req, _res, next) =>
  req.user.role === 'BUSINESS_OWNER' && !req.support ? next() : next(createError('Only the owner can see maintenance access.', 403))

router.get('/access', ownerOnly, handle((req) => getAccess(req.user)))
router.patch('/access/:id', ownerOnly, validateParams(idParam()), validate(z.object({ enabled: z.boolean() }).strict()), handle(
  (req) => setAccess(req.user, req.params.id, req.body.enabled),
  { message: 'Saved.' }
))

export default router
