import express from 'express'

import {
  createPayment,
  getPayments,
  getPaymentById,
  verifyPayment,
  rejectPayment,
  createTenantPayment,
  getTenantPaymentInformation,
  getTenantPaymentHistory,
} from '../controllers/paymentController.js'

import { protect } from '../middlewares/authMiddleware.js'

import {
  validate,
  validateParams,
  validateQuery,
} from '../middlewares/validateMiddleware.js'

import {
  paymentIdParamSchema,
  createPaymentSchema,
  paymentListQuerySchema,
  rejectPaymentSchema,
  tenantPaymentHistoryQuerySchema,
} from '../validators/paymentValidator.js'

import {
  createTenantPaymentSchema,
} from '../validators/tenantPaymentValidator.js'

import { z } from 'zod'
import { handle, objectId } from '../utils/http.js'
import { listCollectable } from '../services/collectionService.js'
import { listRecordedReferences } from '../services/recordedReferenceService.js'

import { kycUpload } from '../middlewares/kycUpload.js'
import { sendKycFile } from '../services/kycStorage.js'
import { addPaymentProof, findPaymentProof } from '../services/paymentProofService.js'
import { correctPayment } from '../services/paymentCorrectionService.js'
import Payment from '../models/Payment.js'
import RentDue from '../models/RentDue.js'
import { MONTH_PATTERN } from '../utils/dueState.js'

const router = express.Router()

// --------------------------------------------------
// GET PAYMENTS
// --------------------------------------------------

router.get(
  '/',
  protect,
  validateQuery(
    paymentListQuerySchema
  ),
  getPayments
)

// --------------------------------------------------
// CREATE PAYMENT
// --------------------------------------------------

router.post(
  '/',
  protect,
  validate(createPaymentSchema),
  createPayment
)

// --------------------------------------------------
// RENT THAT CAN BE COLLECTED NOW (declared before '/:paymentId')
// --------------------------------------------------

router.get('/collectable', protect, validateQuery(z.object({ propertyId: objectId.optional() })), handle(
  async (req) => ({ dues: await listCollectable({ user: req.user, ...req.validatedQuery }) })
))

// Transaction numbers already recorded, for bank matching (declared before '/:paymentId').
router.get('/recorded-references', protect, handle((req) => listRecordedReferences({ user: req.user })))

// --------------------------------------------------
// TENANT PAYMENT INFORMATION
// --------------------------------------------------

router.get(
  '/tenant/summary',
  protect,
  getTenantPaymentInformation
)

// --------------------------------------------------
// TENANT SUBMIT RENT PAYMENT
// --------------------------------------------------

router.post(
  '/tenant',
  protect,
  validate(
    createTenantPaymentSchema
  ),
  createTenantPayment
)

router.get(
  '/tenant/history',
  protect,
  validateQuery(tenantPaymentHistoryQuerySchema),
  getTenantPaymentHistory
)

// --------------------------------------------------
// GET PAYMENT BY ID
// --------------------------------------------------

router.get(
  '/:paymentId',
  protect,
  validateParams(
    paymentIdParamSchema
  ),
  getPaymentById
)

// --------------------------------------------------
// VERIFY PAYMENT
// --------------------------------------------------

// The resident's optional payment photo.
router.post('/:paymentId/proof', protect, validateParams(paymentIdParamSchema), kycUpload, handle(
  (req) => addPaymentProof({ user: req.user, paymentId: req.params.paymentId, file: req.file }),
  { status: 201, message: 'Photo added.' }
))

router.get('/:paymentId/proof', protect, validateParams(paymentIdParamSchema), async (req, res, next) => {
  try {
    await sendKycFile(res, await findPaymentProof({ user: req.user, paymentId: req.params.paymentId }))
  } catch (error) {
    next(error)
  }
})

// Fix a wrongly recorded payment: amount, how paid, date, or which month's bill. Owner, or a manager who verifies.
router.patch(
  '/:paymentId/correct',
  protect,
  validateParams(paymentIdParamSchema),
  validate(z.object({
    amount: z.number({ message: 'Enter the amount.' }).positive('Enter the amount.').max(10000000).optional(),
    method: z.enum(['CASH', 'UPI'], { message: 'Choose cash or UPI.' }).optional(),
    paymentDate: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/, 'Choose a date.').optional(),
    rentDueId: objectId.optional(),
    // A month typed as YYYY-MM must be a real month, so 2026-13 is refused.
    billingMonth: z.string().regex(MONTH_PATTERN, 'Choose a month.').optional(),
    transactionReference: z.string().trim().max(100).nullable().optional(),
  }).strict().refine((b) => Object.keys(b).length > 0, { message: 'Change something.' })),
  handle(async (req) => {
    const data = { ...req.body }
    if (data.billingMonth && !data.rentDueId) {
      const own = await Payment.findOne({ _id: req.params.paymentId, organization: req.user.organization }).select('tenant').lean()
      const due = own && await RentDue.findOne({ organization: req.user.organization, tenant: own.tenant, billingMonth: data.billingMonth, status: { $ne: 'CANCELLED' } }).select('_id').lean()
      if (!due) { const e = new Error('There is no bill for that month.'); e.statusCode = 404; throw e }
      data.rentDueId = String(due._id)
    }
    delete data.billingMonth
    return correctPayment({ user: req.user, paymentId: req.params.paymentId, data })
  }, { message: 'Payment fixed.' })
)

router.post(
  '/:paymentId/verify',
  protect,
  validateParams(
    paymentIdParamSchema
  ),
  verifyPayment
)

// --------------------------------------------------
// REJECT PAYMENT
// --------------------------------------------------

router.post(
  '/:paymentId/reject',
  protect,
  validateParams(
    paymentIdParamSchema
  ),
  validate(rejectPaymentSchema),
  rejectPayment
)

export default router