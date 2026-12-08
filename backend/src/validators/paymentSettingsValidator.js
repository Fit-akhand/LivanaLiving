import { z } from 'zod'
import { cleanAccountNumber, cleanIfsc, isAccountNumber, isBankName, isHolderName, isIfsc, isQrDataUrl, isUpiId } from '../utils/bankRules.js'

const objectIdRegex = /^[0-9a-fA-F]{24}$/

export const propertyIdParamSchema = z.object({
  propertyId: z.string().regex(objectIdRegex, 'Invalid property ID'),
})

// An empty box clears the value.
const optional = (schema) => z.preprocess((v) => (typeof v === 'string' && !v.trim() ? null : v), schema.nullable().optional())
const text = (max) => z.string().trim().max(max, `Use at most ${max} characters`)

const fields = {
  upiId: optional(text(100).refine(isUpiId, 'Enter the UPI ID as name@bank')),
  accountName: optional(text(150)),
  accountHolderName: optional(text(100).transform((v) => v.replace(/\s+/g, ' ')).refine(isHolderName, 'Enter the account holder name as it appears in the bank')),
  accountNumber: optional(z.string().max(30).transform(cleanAccountNumber).refine(isAccountNumber, 'An account number is 9 to 18 digits')),
  ifsc: optional(z.string().max(20).transform(cleanIfsc).refine(isIfsc, 'An IFSC is 4 letters, then 0, then 6 letters or digits')),
  bankName: optional(text(100).transform((v) => v.replace(/\s+/g, ' ')).refine(isBankName, 'Enter the bank name')),
  qrImageUrl: optional(text(1000).refine((v) => /^https:\/\/\S+$/i.test(v), 'The QR picture link must start with https://')),
  qrImageData: optional(z.string().max(560000, 'The QR picture is too large.').refine(isQrDataUrl, 'Upload a PNG, JPG or WEBP picture up to 400 KB.')),
  paymentInstructions: optional(text(500)),
  isEnabled: z.boolean().optional(),
  // Use the same UPI and bank details for every property.
  applyToAll: z.boolean().optional(),
}

export const createPaymentSettingsSchema = z
  .object(fields)
  .strict()
  .refine((data) => data.upiId || data.qrImageUrl || data.qrImageData || data.accountNumber, {
    message: 'Add a UPI ID, a QR picture or bank account details.',
  })

export const updatePaymentSettingsSchema = z
  .object(fields)
  .strict()
  .refine((data) => Object.keys(data).some((key) => key !== 'applyToAll'), {
    message: 'At least one field is required to update payment settings.',
  })
