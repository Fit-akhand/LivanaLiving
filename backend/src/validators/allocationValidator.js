import { z } from 'zod'
import { MONEY_METHODS } from '../models/Booking.js'
import { ID_TYPES } from '../models/Tenant.js'
import { phoneField } from '../utils/http.js'

const objectId = z.string().regex(/^[0-9a-fA-F]{24}$/, 'Invalid ID')
const rupees = z.coerce.number().int('Use whole rupees.').min(0).max(10_000_000)
const monthField = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Choose a valid month (YYYY-MM).')
const dateText = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Enter a valid date (YYYY-MM-DD).')

export const allocationIdParamSchema = z.object({
  allocationId: objectId,
})

export const createAllocationSchema = z.object({
  tenantId: objectId,
  bedId: objectId,
  startDate: z.coerce.date({
    message: 'Enter a valid start date',
  }),
  notes: z
    .string()
    .trim()
    .max(500, 'Notes cannot exceed 500 characters')
    .optional()
    .or(z.literal('')),
})

export const endAllocationSchema = z.object({
  endDate: z.coerce.date({
    message: 'Enter a valid end date',
  }),
})

export const addExistingResidentSchema = z
  .object({
    bedId: objectId,
    name: z.string().trim().min(2, 'Enter the resident’s full name.').max(100),
    phone: phoneField,
    email: z.string().trim().email('Enter a valid email address.').max(120).optional().or(z.literal('')),
    gender: z.enum(['MALE', 'FEMALE', 'OTHER'], { message: 'Choose the gender.' }),
    moveInDate: z.coerce.date({ message: 'Enter the date of shifting.' }),
    monthlyRent: rupees.refine((n) => n > 0, 'Enter the monthly rent.'),
    cycle: z.enum(['1 to 7', '15 to 20', '1_TO_7', '15_TO_20']).optional(),
    dueDay: z.coerce.number().int().min(1).max(28).optional(),
    makeAgreement: z.boolean(),
    agreement: z
      .object({
        fatherName: z.string().trim().min(2, 'Enter father’s full name.').max(100),
        motherName: z.string().trim().min(2, 'Enter mother’s full name.').max(100),
        singleNameOk: z.boolean().optional().default(false),
        permanentAddress: z.string().trim().min(5, 'Enter the permanent address.').max(400),
        idType: z.enum(ID_TYPES, { message: 'Choose a valid ID type.' }),
        idNumber: z.string().trim().min(4, 'Enter at least the last 4 characters of the ID.').max(30),
        agreementMonths: z.coerce.number().int().min(1).max(60),
        lockInMonths: z.coerce.number().int().min(0).max(60),
        expectedMoveOutDate: z.union([z.literal(''), z.null(), z.coerce.date()]).optional(),
      })
      .strict()
      .optional()
      .nullable(),
    security: z
      .object({
        amount: rupees,
        agreed: rupees.optional(),
        agreedAmount: rupees.optional(),
        receivedOn: dateText.optional(),
        method: z.enum(MONEY_METHODS).optional().default('CASH'),
        reference: z.string().trim().max(100).optional().or(z.literal('')),
      })
      .strict()
      .optional()
      .nullable(),
    rent: z
      .object({
        mode: z.enum(['PAID', 'UNPAID']),
        fromMonth: monthField,
        amount: rupees.optional(),
        paymentDate: dateText.optional(),
        method: z.enum(MONEY_METHODS).optional().default('CASH'),
        reference: z.string().trim().max(100).optional().or(z.literal('')),
      })
      .strict(),
    markVerified: z.boolean().optional(),
  })
  .strict()
  .superRefine((data, ctx) => {
    if (data.makeAgreement && !data.agreement) {
      ctx.addIssue({
        code: 'custom',
        path: ['agreement'],
        message: 'Fill in every agreement detail when Make agreement is Yes.',
      })
    }
    if (data.makeAgreement && data.agreement && data.agreement.lockInMonths > data.agreement.lockInMonths + 100 && false) {
      // handled below
    }
    if (data.makeAgreement && data.agreement && data.agreement.lockInMonths > data.agreement.agreementMonths) {
      ctx.addIssue({
        code: 'custom',
        path: ['agreement', 'lockInMonths'],
        message: 'The lock-in period cannot be longer than the agreement.',
      })
    }
    if (data.rent.mode === 'PAID') {
      if (!data.rent.amount || data.rent.amount < 1) {
        ctx.addIssue({
          code: 'custom',
          path: ['rent', 'amount'],
          message: 'Enter the rent amount received.',
        })
      }
      if (data.rent.method === 'UPI' && !data.rent.reference?.trim()) {
        ctx.addIssue({
          code: 'custom',
          path: ['rent', 'reference'],
          message: 'Enter the UPI transaction reference (UTR).',
        })
      }
    }
    if (data.security && data.security.amount > 0 && data.security.method === 'UPI' && !data.security.reference?.trim()) {
      ctx.addIssue({
        code: 'custom',
        path: ['security', 'reference'],
        message: 'Enter the UPI transaction reference (UTR) for security.',
      })
    }
  })
