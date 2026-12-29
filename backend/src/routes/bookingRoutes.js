import express from 'express'
import { z } from 'zod'

import { bookingsOn } from '../middlewares/appControlMiddleware.js'
import { protect } from '../middlewares/authMiddleware.js'
import { validate, validateParams, validateQuery } from '../middlewares/validateMiddleware.js'
import { handle, idParam, objectId, phoneField } from '../utils/http.js'
import { BOOKING_STATUSES, MONEY_METHODS } from '../models/Booking.js'
import { ENQUIRY_SOURCES } from '../models/Enquiry.js'
import {
  accessByProperty, addReceipt, bedOptions, upiDetails, cancelBooking, confirmBooking, createBooking, deleteBooking,
  expirePendingBookings, getBooking, listBookings, updateBooking,
} from '../services/bookingService.js'
import { moveIn } from '../services/moveInService.js'
import { saveKeyOf } from '../services/saveOnce.js'
import { referralInput } from './enquiryRoutes.js'
import { kycUpload } from '../middlewares/kycUpload.js'
import { ID_TYPES } from '../models/Tenant.js'
import { addBookingDocument, findBookingDocument, removeBookingDocument, saveBookingDetails } from '../services/bookingKycService.js'
import { sendKycFile } from '../services/kycStorage.js'

const router = express.Router()
router.use(protect)

const date = z.coerce.date({ message: 'Enter a valid date.' })
const rupees = z.coerce.number().int('Use whole rupees.').min(0).max(10_000_000)
const gender = z.enum(['MALE', 'FEMALE', 'OTHER']).nullable().optional()
const sharing = z.enum(['SINGLE', 'DOUBLE', 'TRIPLE', 'DORMITORY', 'ANY']).nullable().optional()
export const moneyReceived = z.object({
  amount: z.coerce.number().int('Use whole rupees.').min(1).max(10_000_000),
  method: z.enum(MONEY_METHODS),
  reference: z.string().trim().max(100).optional(),
}).strict()
const email = z.string().trim().email().max(120).optional().or(z.literal(''))

// Agreement terms asked at booking and at move-in.
const agreementTerms = {
  agreementMonths: z.coerce.number().int().min(1).max(60).optional(),
  lockInMonths: z.coerce.number().int().min(0).max(60).optional(),
  expectedMoveOutDate: z.union([z.literal(''), z.null(), z.coerce.date()]).optional(),
}

router.get('/', validateQuery(z.object({
  propertyId: objectId.optional(),
  status: z.enum([...BOOKING_STATUSES, 'OPEN', 'ALL']).default('OPEN'),
  search: z.string().max(50).optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
})), handle((req) => listBookings({ user: req.user, ...req.validatedQuery })))

router.get('/upi', validateQuery(z.object({ propertyId: objectId })), handle((req) => upiDetails({ user: req.user, ...req.validatedQuery })))

router.get('/access', handle((req) => accessByProperty(req.user)))

router.get('/beds', validateQuery(z.object({
  propertyId: objectId,
  moveInDate: date.optional(),
  bookingId: objectId.optional(),
})), handle((req) => bedOptions({ user: req.user, ...req.validatedQuery })))

router.post('/', bookingsOn, validate(z.object({
  propertyId: objectId,
  enquiryId: objectId.optional(),
  // How a walk-in reached you (used when there is no enquiry yet).
  source: z.enum(ENQUIRY_SOURCES).optional(),
  referral: referralInput.optional(),
  name: z.string().trim().min(2, 'Enter the name.').max(100),
  phone: phoneField,
  email,
  gender,
  sharing,
  roomId: objectId.nullable().optional(),
  bedId: objectId.nullable().optional(),
  expectedMoveInDate: date,
  ...agreementTerms,
  monthlyRent: rupees.optional(),
  depositAmount: rupees.optional(),
  amount: rupees.optional(),
  receipt: moneyReceived.optional(),
  notes: z.string().trim().max(2000).optional(),
}).strict()), handle((req) => createBooking({ user: req.user, data: req.body }), { status: 201, message: 'Booking saved.' }))

router.post('/expire', handle((req) => expirePendingBookings({ user: req.user })))

router.get('/:id', validateParams(idParam()), handle((req) => getBooking({ user: req.user, id: req.params.id })))

router.patch('/:id', validateParams(idParam()), validate(z.object({
  expectedMoveInDate: date.optional(),
  ...agreementTerms,
  roomId: objectId.nullable().optional(),
  bedId: objectId.nullable().optional(),
  sharing,
  gender,
  monthlyRent: rupees.optional(),
  depositAmount: rupees.optional(),
  amount: rupees.optional(),
  notes: z.string().trim().max(2000).optional(),
}).strict().refine((data) => Object.keys(data).length > 0, { message: 'Nothing to change.' })),
handle((req) => updateBooking({ user: req.user, id: req.params.id, data: req.body }), { message: 'Booking updated.' }))

router.post('/:id/receipts', validateParams(idParam()), validate(moneyReceived), handle(
  (req) => addReceipt({ user: req.user, key: saveKeyOf(req), id: req.params.id, receipt: req.body }),
  { status: 201, message: 'Payment recorded.' }
))

router.patch('/:id/confirm', validateParams(idParam()), handle(
  (req) => confirmBooking({ user: req.user, id: req.params.id }),
  { message: 'Booking confirmed.' }
))

router.patch('/:id/cancel', validateParams(idParam()), validate(z.object({
  reason: z.string().trim().max(1000).optional(),
  refundAmount: rupees.optional(),
  refundMethod: z.enum(MONEY_METHODS).optional(),
}).strict()), handle((req) => cancelBooking({ user: req.user, id: req.params.id, ...req.body }), { message: 'Booking cancelled.' }))

router.post('/:id/move-in', validateParams(idParam()), validate(z.object({
  bedId: objectId,
  moveInDate: date,
  ...agreementTerms,
  name: z.string().trim().min(2).max(100).optional(),
  phone: phoneField.optional(),
  email,
  gender: z.enum(['MALE', 'FEMALE', 'OTHER']).optional(),
  emergencyContact: z.object({
    name: z.string().trim().max(100).optional(),
    phone: z.string().trim().max(16).optional(),
    relationship: z.string().trim().max(50).optional(),
  }).strict().optional(),
  monthlyRent: rupees.refine((n) => n > 0, 'Enter the monthly rent.'),
  dueDay: z.coerce.number().int().min(1).max(28).optional(),
  cycle: z.enum(['1 to 7', '15 to 20', '1_TO_7', '15_TO_20']).optional(),
  firstMonthRent: rupees,
  depositAmount: rupees,
  tokenAppliesTo: z.enum(['DEPOSIT', 'RENT']).default('RENT'),
  depositNow: moneyReceived.optional(),
  rentNow: moneyReceived.optional(),
  markVerified: z.boolean().optional(),
  // Quick move-in: ID, licence and agreement details are added later.
  skipDetails: z.boolean().optional(),
}).strict()), handle((req) => moveIn({ user: req.user, bookingId: req.params.id, data: req.body }), { status: 201, message: 'Moved in.' }))

// ID details and photos taken while booking.
const optionalText = (max) => z.string().trim().max(max).optional()
router.put('/:id/details', validateParams(idParam()), validate(z.object({
  fatherName: optionalText(100),
  motherName: optionalText(100),
  singleNameOk: z.boolean().optional(),
  dateOfBirth: z.union([z.literal(''), z.null(), z.coerce.date()]).optional(),
  permanentAddress: optionalText(400),
  idType: z.enum(ID_TYPES).or(z.literal('')).optional(),
  idNumber: optionalText(30),
}).strict()), handle((req) => saveBookingDetails({ user: req.user, id: req.params.id, data: req.body }), { message: 'Details saved.' }))

const documentParams = validateParams(z.object({ id: objectId, docId: objectId }))

router.post('/:id/documents', validateParams(idParam()), kycUpload, handle(
  (req) => addBookingDocument({ user: req.user, id: req.params.id, kind: String(req.body?.kind || ''), file: req.file }),
  { status: 201, message: 'File uploaded.' }
))

router.get('/:id/documents/:docId/file', documentParams, async (req, res, next) => {
  try {
    await sendKycFile(res, await findBookingDocument({ user: req.user, id: req.params.id, docId: req.params.docId }))
  } catch (error) {
    next(error)
  }
})

router.delete('/:id/documents/:docId', documentParams, handle(
  (req) => removeBookingDocument({ user: req.user, id: req.params.id, docId: req.params.docId }),
  { message: 'File removed.' }
))

router.delete('/:id', validateParams(idParam()), handle((req) => deleteBooking({ user: req.user, id: req.params.id }), { message: 'Booking deleted.' }))

export default router
