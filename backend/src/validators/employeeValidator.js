import { z } from 'zod'
import { payerIdSchema } from './expenseValidator.js'
import { EMPLOYEE_DOCUMENT_KINDS, EMPLOYEE_ID_TYPES } from '../models/Employee.js'
import { ATTENDANCE_STATUSES } from '../models/Attendance.js'

const dateText = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use the format YYYY-MM-DD')
const monthText = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Use the format YYYY-MM')
const id = z.string().regex(/^[a-f\d]{24}$/i, 'Invalid id')

const text = (max) => z.string().trim().max(max).transform((v) => v || null).nullable().optional()

const employeeBody = {
  propertyId: id,
  name: z.string().trim().min(2).max(100),
  phone: z.string().trim().max(20).optional().nullable(),
  designation: z.string().trim().min(2).max(60),
  payType: z.enum(['MONTHLY', 'DAILY']).default('MONTHLY'),
  // Empty means the salary is not confirmed yet.
  salary: z.number().min(0).max(10_000_000).nullable().optional(),
  weeklyOff: z.number().int().min(0).max(6).nullable().optional(),
  joinDate: dateText,
  address: text(300),
  dateOfBirth: dateText.nullable().optional(),
  familyContact: z.object({ name: text(100), phone: text(20), relation: text(40) }).strict().optional(),
  idType: z.enum(EMPLOYEE_ID_TYPES).nullable().optional(),
  idLast4: z.string().trim().regex(/^[a-z\d]{4}$/i, 'Write only the last 4 characters of the ID number.').nullable().optional(),
  notes: text(1000),
}

const owed = z.number().int().min(0).max(10_000_000).optional()
export const createEmployeeSchema = z.object({ ...employeeBody, leftDate: dateText.optional(), owedAtLeaving: owed }).strict()
export const updateEmployeeSchema = z.object(employeeBody).partial().strict()

export const employeeStatusSchema = z.object({
  status: z.enum(['ACTIVE', 'LEFT']),
  leftDate: dateText.optional(),
  owedAtLeaving: owed,
}).strict()

export const documentKindSchema = z.object({ kind: z.enum(EMPLOYEE_DOCUMENT_KINDS, { message: 'Choose what this paper is.' }) })
export const documentParamSchema = z.object({ id, docId: id })
export const advanceListQuerySchema = z.object({ propertyId: id.optional(), month: monthText.optional() })

export const employeeListQuerySchema = z.object({
  propertyId: id.optional(),
  status: z.enum(['ACTIVE', 'LEFT']).optional(),
})

// No property means every employee the user may see.
export const attendanceSheetQuerySchema = z.object({ propertyId: id.optional(), date: dateText })

export const saveAttendanceSchema = z.object({
  propertyId: id.optional(),
  date: dateText,
  entries: z.array(z.object({
    employeeId: id,
    status: z.enum(ATTENDANCE_STATUSES).nullable(),
    note: z.string().trim().max(200).optional().nullable(),
  })).min(1).max(500),
}).strict()

export const registerQuerySchema = z.object({ month: monthText, propertyId: id.optional() })
export const dueQuerySchema = z.object({ propertyId: id.optional() })

export const monthAttendanceQuerySchema = z.object({ employeeId: id, month: monthText })

export const createAdjustmentSchema = z.object({
  employeeId: id,
  type: z.enum(['ADVANCE', 'DEDUCTION', 'BONUS']),
  amount: z.number().int().min(1).max(10_000_000),
  reason: z.string().trim().max(200).optional().nullable(),
  date: dateText,
  month: monthText.optional(),
  // ADVANCE only: how the money was given, and by whom.
  method: z.enum(['CASH', 'UPI', 'BANK_TRANSFER', 'OTHER']).optional(),
  spentBy: payerIdSchema,
  givenBy: z.string().trim().max(100).optional().nullable(),
}).strict().refine((body) => body.type !== 'ADVANCE' || body.method, { message: 'Say how the advance was given.', path: ['method'] })

export const adjustmentListQuerySchema = z.object({ employeeId: id.optional(), month: monthText.optional() })

export const generatePayrollSchema = z.object({ month: monthText, propertyId: id.optional() }).strict()
export const payrollListQuerySchema = z.object({ month: monthText, propertyId: id.optional() })

export const payPayrollSchema = z.object({
  method: z.enum(['CASH', 'UPI', 'BANK_TRANSFER', 'OTHER']),
  spentBy: payerIdSchema,
  reference: z.string().trim().max(100).optional().nullable(),
  paidOn: dateText.optional(),
}).strict()

export const idParamSchema = z.object({ id })
