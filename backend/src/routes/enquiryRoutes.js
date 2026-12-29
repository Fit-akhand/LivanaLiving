import express from 'express'
import { z } from 'zod'

import { protect } from '../middlewares/authMiddleware.js'
import { validate, validateParams, validateQuery } from '../middlewares/validateMiddleware.js'
import { handle, idParam, objectId, optionalDate, phoneField } from '../utils/http.js'
import { addVisit, createEnquiry, getEnquiry, listEnquiries, updateEnquiry, deleteEnquiry, updateVisit } from '../services/enquiryService.js'
import { ENQUIRY_SOURCES, ENQUIRY_STATUSES, VISIT_OUTCOMES } from '../models/Enquiry.js'
import { payerIdSchema } from '../validators/expenseValidator.js'
import { applyToRent, listReferrals, payReward } from '../services/referralService.js'

const router = express.Router()
router.use(protect)

// Who referred this person: a resident (tenantId) or anyone else (name and phone).
export const referralInput = z.object({
  tenantId: objectId.optional(),
  name: z.string().trim().max(100).optional(),
  phone: z.string().trim().max(16).optional(),
  reward: z.coerce.number().int('Use whole rupees.').min(0).max(1_000_000).optional(),
}).strict()

const sharing = z.enum(['SINGLE', 'DOUBLE', 'TRIPLE', 'DORMITORY', 'ANY']).nullable().optional()
const gender = z.enum(['MALE', 'FEMALE', 'OTHER']).nullable().optional()

router.get(
  '/',
  validateQuery(z.object({
    status: z.enum([...ENQUIRY_STATUSES, 'OPEN', 'ALL']).optional(),
    propertyId: objectId.optional(),
    search: z.string().max(50).optional(),
  })),
  handle((req) => listEnquiries({ user: req.user, ...req.validatedQuery }))
)

router.post(
  '/',
  validate(z.object({
    propertyId: objectId,
    name: z.string().trim().min(2, 'Enter the name.').max(100),
    phone: phoneField,
    email: z.string().trim().email().max(120).optional().or(z.literal('')),
    gender,
    sharing,
    moveInDate: optionalDate,
    message: z.string().trim().max(1000).optional(),
    source: z.enum(ENQUIRY_SOURCES).optional(),
    referral: referralInput.optional(),
  }).strict()),
  handle((req) => createEnquiry({ user: req.user, data: req.body }), { status: 201, message: 'Enquiry added.' })
)

// Referral rewards. Declared before '/:id' so "referrals" is not read as an id.
router.get('/referrals', validateQuery(z.object({ propertyId: objectId.optional() })), handle((req) => listReferrals({ user: req.user, ...req.validatedQuery })))

router.post('/:id/referral/apply', validateParams(idParam()), handle(
  (req) => applyToRent({ user: req.user, enquiryId: req.params.id }),
  { message: 'Reward taken off the rent.' }
))

router.post('/:id/referral/pay', validateParams(idParam()), validate(z.object({ method: z.enum(['CASH', 'UPI', 'BANK_TRANSFER', 'OTHER']), spentBy: payerIdSchema }).strict()), handle(
  (req) => payReward({ user: req.user, enquiryId: req.params.id, ...req.body }),
  { message: 'Reward marked as paid.' }
))

router.delete('/:id', validateParams(idParam()), handle((req) => deleteEnquiry({ user: req.user, id: req.params.id }), { message: 'Enquiry removed.' }))

router.get('/:id', validateParams(idParam()), handle((req) => getEnquiry({ user: req.user, id: req.params.id })))

router.patch(
  '/:id',
  validateParams(idParam()),
  validate(z.object({
    // Booked and joined are set by the booking and move-in steps, not by hand.
    status: z.enum(ENQUIRY_STATUSES.filter((s) => !['BOOKED', 'CONVERTED'].includes(s))).optional(),
    followUpOn: optionalDate,
    visitOn: optionalDate,
    lostReason: z.string().trim().max(200).optional(),
    note: z.string().trim().min(1).max(1000).optional(),
    tenantId: objectId.optional(),
    referral: referralInput.optional(),
  }).strict()),
  handle((req) => updateEnquiry({ user: req.user, id: req.params.id, data: req.body }), { message: 'Enquiry updated.' })
)

router.post(
  '/:id/visits',
  validateParams(idParam()),
  validate(z.object({
    on: z.coerce.date({ message: 'Enter the visit date.' }),
    propertyId: objectId.optional(),
    roomId: objectId.optional(),
    bedId: objectId.optional(),
    outcome: z.enum(VISIT_OUTCOMES).optional(),
    note: z.string().trim().max(500).optional(),
  }).strict()),
  handle((req) => addVisit({ user: req.user, id: req.params.id, data: req.body }), { status: 201, message: 'Visit saved.' })
)

router.patch(
  '/:id/visits/:visitId',
  validateParams(z.object({ id: objectId, visitId: objectId })),
  validate(z.object({
    on: z.coerce.date().optional(),
    outcome: z.enum(VISIT_OUTCOMES).optional(),
    note: z.string().trim().max(500).optional(),
  }).strict()),
  handle((req) => updateVisit({ user: req.user, id: req.params.id, visitId: req.params.visitId, data: req.body }), { message: 'Visit updated.' })
)

export default router
