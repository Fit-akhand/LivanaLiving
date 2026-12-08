import express from 'express'
import { z } from 'zod'

import { protect } from '../middlewares/authMiddleware.js'
import { validateQuery } from '../middlewares/validateMiddleware.js'
import { handle, objectId } from '../utils/http.js'
import { listEndingAgreements } from '../services/agreementEndingService.js'

const router = express.Router()
router.use(protect)

router.get('/ending', validateQuery(z.object({ propertyId: objectId.optional() })), handle((req) => listEndingAgreements({ user: req.user, ...req.validatedQuery })))

export default router
