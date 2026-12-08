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
import { getExpenseSummary } from '../services/expenseSummaryService.js'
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

// One month (or any two days), day by day. Declared before '/:expenseId' so "summary" is not read as an id.
router.get(
  '/summary',
  protect,
  validateQuery(z.object({
    month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Choose a month.').optional(),
    from: day.optional(),
    to: day.optional(),
    propertyId: objectId.optional(),
    category: expenseListQuerySchema.shape.category,
  }).refine((q) => !q.from === !q.to, { message: 'Choose both dates.' })
    .refine((q) => !q.from || q.from <= q.to, { message: 'The first date must not be after the last.' })),
  handle((req) => getExpenseSummary({ user: req.user, ...req.validatedQuery }))
)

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

export default router