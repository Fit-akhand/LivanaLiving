import { z } from 'zod'
import { EXPENSE_CATEGORIES } from '../constants/expenseCategories.js'

// --------------------------------------------------
// EXPENSE ID
// --------------------------------------------------

export const expenseIdParamSchema = z.object({
  expenseId: z
    .string()
    .regex(
      /^[0-9a-fA-F]{24}$/,
      'Invalid expense ID'
    ),
})

// --------------------------------------------------
// PROPERTY ID
// --------------------------------------------------

export const propertyIdParamSchema = z.object({
  propertyId: z
    .string()
    .regex(
      /^[0-9a-fA-F]{24}$/,
      'Invalid property ID'
    ),
})

// --------------------------------------------------
// WHO PAID, TRANSACTION NUMBER
// --------------------------------------------------

export const payerIdSchema = z
  .string()
  .regex(/^(user|employee):[a-f\d]{24}$/i, 'Choose who spent the cash.')
  .optional()
  .nullable()

const transactionNumberSchema = z
  .string()
  .trim()
  .max(60, 'The transaction number cannot exceed 60 characters')
  .optional()
  .nullable()

export const payerFilterSchema = z
  .string()
  .regex(/^(none|online|(user|employee):[a-f\d]{24})$/i, 'Invalid choice.')
  .optional()

// Salary only: whose, and for which month.
const salaryFields = {
  salaryEmployee: z.string().regex(/^[0-9a-fA-F]{24}$/, 'Choose the employee this salary is for.').optional().nullable(),
  salaryMonth: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Choose the month this salary is for.').optional().nullable(),
}

// --------------------------------------------------
// CREATE EXPENSE
// --------------------------------------------------

export const createExpenseSchema = z.object({
  propertyId: z
    .string()
    .regex(
      /^[0-9a-fA-F]{24}$/,
      'Invalid property ID'
    ),

  category: z.enum(EXPENSE_CATEGORIES, {
    message: 'Invalid expense category',
  }),

  amount: z
    .number()
    .positive(
      'Expense amount must be greater than 0'
    ),

  paymentMethod: z.enum([
    'CASH',
    'UPI',
    'BANK_TRANSFER',
    'CARD',
    'OTHER',
  ], {
    message: 'Invalid payment method',
  }),

  expenseDate: z.coerce.date(),

  // Who spent the cash: a key from GET /expenses/payers.
  spentBy: payerIdSchema,

  transactionNumber: transactionNumberSchema,

  ...salaryFields,

  description: z
    .string()
    .trim()
    .max(
      500,
      'Description cannot exceed 500 characters'
    )
    .optional()
    .nullable(),

  receiptUrl: z
    .string()
    .trim()
    .max(
      1000,
      'Receipt URL cannot exceed 1000 characters'
    )
    .optional()
    .nullable(),

  paidTo: z
    .string()
    .trim()
    .max(120, '"Paid to" cannot exceed 120 characters')
    .optional()
    .nullable(),

  otherType: z
    .string()
    .trim()
    .max(60, '"What type" cannot exceed 60 characters')
    .optional()
    .nullable(),
}).refine((data) => data.category !== 'OTHER' || Boolean(data.otherType), {
  path: ['otherType'],
  message: 'Say what type of expense this is.',
})

// --------------------------------------------------
// UPDATE EXPENSE
// --------------------------------------------------

export const updateExpenseSchema = z
  .object({
    category: z
      .enum(EXPENSE_CATEGORIES, {
        message: 'Invalid expense category',
      })
      .optional(),

    amount: z
      .number()
      .positive(
        'Expense amount must be greater than 0'
      )
      .optional(),

    paymentMethod: z
      .enum([
        'CASH',
        'UPI',
        'BANK_TRANSFER',
        'CARD',
        'OTHER',
      ], {
        message: 'Invalid payment method',
      })
      .optional(),

    expenseDate: z.coerce.date().optional(),

    // "online" writes the set name on an old online entry that has none.
    spentBy: z.union([z.literal('online'), payerIdSchema]),

    transactionNumber: transactionNumberSchema,

    ...salaryFields,

    description: z
      .string()
      .trim()
      .max(
        500,
        'Description cannot exceed 500 characters'
      )
      .optional()
      .nullable(),

    receiptUrl: z
      .string()
      .trim()
      .max(
        1000,
        'Receipt URL cannot exceed 1000 characters'
      )
      .optional()
      .nullable(),

    paidTo: z
      .string()
      .trim()
      .max(120, '"Paid to" cannot exceed 120 characters')
      .optional()
      .nullable(),

    otherType: z
      .string()
      .trim()
      .max(60, '"What type" cannot exceed 60 characters')
      .optional()
      .nullable(),
  })
  .refine(
    (data) => Object.keys(data).length > 0,
    {
      message:
        'At least one field is required to update the expense.',
    }
  )

// --------------------------------------------------
// VOID EXPENSE
// --------------------------------------------------

export const voidExpenseSchema = z.object({
  reason: z
    .string()
    .trim()
    .min(
      1,
      'Void reason is required'
    )
    .max(
      500,
      'Void reason cannot exceed 500 characters'
    ),
})

// --------------------------------------------------
// EXPENSE LIST QUERY
// --------------------------------------------------

export const expenseListQuerySchema = z.object({
  propertyId: z
    .string()
    .regex(
      /^[0-9a-fA-F]{24}$/,
      'Invalid property ID'
    )
    .optional(),

  category: z
    .enum(EXPENSE_CATEGORIES)
    .optional(),

  paymentMethod: z
    .enum([
      'CASH',
      'UPI',
      'BANK_TRANSFER',
      'CARD',
      'OTHER',
    ])
    .optional(),

  status: z
    .enum([
      'ACTIVE',
      'VOIDED',
    ])
    .optional(),

  payer: payerFilterSchema,

  startDate: z.coerce.date().optional(),

  endDate: z.coerce.date().optional(),
})