import { z } from 'zod'

const objectIdRegex =
  /^[0-9a-fA-F]{24}$/

export const createTenantPaymentSchema =
  z.object({
    rentDueId: z
      .string()
      .regex(
        objectIdRegex,
        'Invalid rent due ID'
      ),

    amount: z
      .number()
      .positive(
        'Payment amount must be greater than zero'
      ),

    // ONLINE is a bank transfer to the company's account.
    method: z
      .enum(['UPI', 'ONLINE']),

    transactionReference: z
      .string()
      .trim()
      .toUpperCase(),

    paymentDate: z
      .string()
      .datetime()
      .or(
        z.string().date()
      ),

    notes: z
      .string()
      .trim()
      .max(
        500,
        'Notes cannot exceed 500 characters'
      )
      .optional(),
  }).superRefine((data, ctx) => {
    const problem = (message) => ctx.addIssue({ code: 'custom', path: ['transactionReference'], message })
    // A UPI reference (UTR) is always 12 digits. GPay, PhonePe, Paytm and every bank show the same number.
    if (data.method === 'UPI' && !/^\d{12}$/.test(data.transactionReference)) {
      problem('Enter the 12 digit UPI reference number (UTR) from your payment app')
    }
    // NEFT, IMPS and RTGS references are 8 to 22 letters and digits.
    if (data.method === 'ONLINE' && !/^[A-Z0-9]{8,22}$/.test(data.transactionReference)) {
      problem('Enter the reference number (UTR) of your bank transfer')
    }
  })