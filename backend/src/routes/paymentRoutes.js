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
import { collectMany } from '../services/lumpPaymentService.js'
import { utrSummary } from '../services/utrService.js'
import { adjustDue, adjustFromSecurity } from '../services/dueAdjustmentService.js'
import { paymentPage } from '../services/moneyLists.js'
import { saveKeyOf } from '../services/saveOnce.js'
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

// The Payments page: 50 at a time, with search and totals over all of them (declared before '/:paymentId').
router.get('/page', protect, validateQuery(z.object({
  page: z.coerce.number().int().min(1).max(10000).optional(),
  status: z.enum(['PENDING', 'VERIFIED', 'REJECTED']).optional(),
  method: z.enum(['CASH', 'UPI', 'ONLINE']).optional(),
  propertyId: objectId.optional(),
  search: z.string().trim().max(60).optional(),
}).strict()), handle((req) => paymentPage({ user: req.user, ...req.validatedQuery })))

// Transaction numbers already recorded, for bank matching (declared before '/:paymentId').
router.get('/recorded-references', protect, handle((req) => listRecordedReferences({ user: req.user })))

// One amount shared over many months (declared before '/:paymentId').
router.post('/collect-many', protect, validate(z.object({
  tenantId: objectId,
  amount: z.number({ message: 'Enter the amount.' }).positive('Enter the amount.').max(10000000),
  method: z.enum(['CASH', 'UPI'], { message: 'Choose cash or UPI.' }),
  transactionReference: z.string().trim().max(100).nullable().optional(),
  paymentDate: z.coerce.date(),
  notes: z.string().trim().max(500).nullable().optional(),
  verify: z.boolean().optional(),
}).strict()
  .refine((b) => b.method !== 'UPI' || b.transactionReference, { path: ['transactionReference'], message: 'Transaction reference is required for UPI payments' })
  .refine((b) => b.method !== 'CASH' || !b.transactionReference, { path: ['transactionReference'], message: 'Transaction reference is not allowed for cash payments' })
), handle((req) => collectMany({ user: req.user, key: saveKeyOf(req), ...req.body }), { status: 201, message: 'Payments recorded.' }))

// Everything recorded under one transaction number.
router.get('/utr', protect, validateQuery(z.object({ reference: z.string().trim().min(1, 'Type the transaction number.').max(100) })), handle(
  (req) => utrSummary({ user: req.user, reference: req.validatedQuery.reference })
))

const note = z.string({ message: 'Write a note.' }).trim().min(3, 'Write a note (at least 3 letters).').max(300)
router.post('/dues/:dueId/adjust', protect, validateParams(z.object({ dueId: objectId })), validate(z.object({
  kind: z.enum(['DISCOUNT', 'ADJUSTMENT']),
  change: z.number({ message: 'Enter the amount.' }).min(-1000000).max(1000000).refine((n) => n !== 0, 'Enter the amount.'),
  note,
}).strict()), handle((req) => adjustDue({ user: req.user, key: saveKeyOf(req), dueId: req.params.dueId, ...req.body }), { message: 'Rent changed.' }))

router.post('/dues/:dueId/from-security', protect, validateParams(z.object({ dueId: objectId })), validate(z.object({
  amount: z.number({ message: 'Enter the amount.' }).positive('Enter the amount.').max(1000000),
  note,
}).strict()), handle((req) => adjustFromSecurity({ user: req.user, key: saveKeyOf(req), dueId: req.params.dueId, ...req.body }), { message: 'Adjusted from the security.' }))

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