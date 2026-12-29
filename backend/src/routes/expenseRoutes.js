import express from 'express'
import { z } from 'zod'

import {
  createExpense,
  getExpenses,
  getExpenseById,
  updateExpense,
  voidExpense,
} from '../controllers/expenseController.js'

import { protect } from '../middlewares/authMiddleware.js'

import {
  validate,
  validateParams,
  validateQuery,
} from '../middlewares/validateMiddleware.js'

import {
  expenseIdParamSchema,
  createExpenseSchema,
  updateExpenseSchema,
  voidExpenseSchema,
  expenseListQuerySchema,
} from '../validators/expenseValidator.js'
import { getExpenseBreakdown, getExpenseSummary } from '../services/expenseSummaryService.js'
import { payerChoices, payersUsed } from '../services/expensePayerService.js'
import { salaryInPayroll, salaryPeople } from '../services/salaryEntryService.js'
import { addBill, findBill, removeBill } from '../services/expenseService.js'
import { sendKycFile } from '../services/kycStorage.js'
import { kycUpload } from '../middlewares/kycUpload.js'
import { handle, objectId } from '../utils/http.js'

const router = express.Router()
const day = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/, 'Choose a date.')

// --------------------------------------------------
// GET EXPENSES
// --------------------------------------------------

router.get(
  '/',
  protect,
  validateQuery(
    expenseListQuerySchema
  ),
  getExpenses
)

const periodQuery = z.object({
  month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Choose a month.').optional(),
  from: day.optional(),
  to: day.optional(),
  propertyId: objectId.optional(),
  category: expenseListQuerySchema.shape.category,
  payer: expenseListQuerySchema.shape.payer,
}).refine((q) => !q.from === !q.to, { message: 'Choose both dates.' })
  .refine((q) => !q.from || q.from <= q.to, { message: 'The first date must not be after the last.' })

// One month (or any two days), day by day. Declared before '/:expenseId' so "summary" is not read as an id.
router.get(
  '/summary',
  protect,
  validateQuery(periodQuery),
  handle((req) => getExpenseSummary({ user: req.user, ...req.validatedQuery }))
)

// What a total is made of: by type, then who was paid, then each payment.
router.get('/breakdown', protect, validateQuery(periodQuery), handle((req) => getExpenseBreakdown({ user: req.user, ...req.validatedQuery })))

// The people a Salary entry can be for, and whether that month is already in Payroll.
router.get('/salary-people', protect, validateQuery(z.object({ propertyId: objectId })), handle((req) => salaryPeople({ user: req.user, ...req.validatedQuery })))
router.get('/salary-in-payroll', protect, validateQuery(z.object({ employeeId: objectId, month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Choose a month.') })), handle((req) => salaryInPayroll({ user: req.user, ...req.validatedQuery })))

// Who can be chosen as the spender at one property, and who appears on entries (for the filter).
router.get('/payers', protect, validateQuery(z.object({ propertyId: objectId })), handle((req) => payerChoices({ user: req.user, ...req.validatedQuery })))
router.get('/payers-used', protect, validateQuery(z.object({ propertyId: objectId.optional() })), handle((req) => payersUsed({ user: req.user, ...req.validatedQuery })))

// --------------------------------------------------
// CREATE EXPENSE
// --------------------------------------------------

router.post(
  '/',
  protect,
  validate(createExpenseSchema),
  createExpense
)

// --------------------------------------------------
// GET EXPENSE BY ID
// --------------------------------------------------

router.get(
  '/:expenseId',
  protect,
  validateParams(
    expenseIdParamSchema
  ),
  getExpenseById
)

// --------------------------------------------------
// UPDATE EXPENSE
// --------------------------------------------------

router.put(
  '/:expenseId',
  protect,
  validateParams(
    expenseIdParamSchema
  ),
  validate(updateExpenseSchema),
  updateExpense
)

// --------------------------------------------------
// VOID EXPENSE
// --------------------------------------------------

router.post(
  '/:expenseId/void',
  protect,
  validateParams(
    expenseIdParamSchema
  ),
  validate(voidExpenseSchema),
  voidExpense
)

// Bills: private files, sent only after the access check.
const billParams = z.object({ expenseId: objectId, billId: objectId })
router.post('/:expenseId/bills', protect, validateParams(expenseIdParamSchema), kycUpload,
  handle((req) => addBill({ user: req.user, expenseId: req.params.expenseId, file: req.file }).then((expense) => ({ expense })), { status: 201, message: 'Bill added.' }))
router.get('/:expenseId/bills/:billId', protect, validateParams(billParams),
  handle(async (req, res) => { await sendKycFile(res, await findBill({ user: req.user, ...req.params })) }))
router.delete('/:expenseId/bills/:billId', protect, validateParams(billParams),
  handle((req) => removeBill({ user: req.user, ...req.params }).then((expense) => ({ expense })), { message: 'Bill taken off.' }))

export default router