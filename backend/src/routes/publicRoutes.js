import express from 'express'
import { z } from 'zod'

import { bookingsOn } from '../middlewares/appControlMiddleware.js'
import { validate } from '../middlewares/validateMiddleware.js'
import { rateLimit, byBodyField, byIp, HOUR, MINUTE } from '../middlewares/rateLimit.js'
import { handle, optionalDate, phoneField } from '../utils/http.js'
import { createPublicEnquiry, getPublicOrganization, getPublicProperty } from '../services/listingService.js'
import { addReservationProof, checkReservation, createReservation, getReservationStatus, getReserveInfo } from '../services/reservationService.js'
import { resolveTenantLink } from '../services/tenantLinkService.js'
import { residentDocsRouter } from './residentDocsRouter.js'
import { kycUpload } from '../middlewares/kycUpload.js'
import { decideByLink, getApproval, getGateInfo, getVisitorPass, requestVisit } from '../services/guestPassService.js'
import { decisionSchema, visitSchema } from './guestPassRoutes.js'

// Pages anyone can open without signing in: the vacancy page and its enquiry form.
const router = express.Router()

const slug = z.string().trim().toLowerCase().regex(/^[a-z0-9-]{1,60}$/)
const readLimit = rateLimit({ name: 'public-read', windowMs: MINUTE, max: 60, key: byIp })
const enquiryIpLimit = rateLimit({
  name: 'public-enquiry-ip',
  windowMs: HOUR,
  max: 6,
  message: 'Too many enquiries from this network. Please call us instead, or try again in an hour.',
})
const enquiryPhoneLimit = rateLimit({
  name: 'public-enquiry-phone',
  windowMs: 24 * HOUR,
  max: 4,
  key: byBodyField('phone'),
  message: 'We already have your enquiry and will call you soon.',
})

const checkSlugs = (req, res, next) => {
  const ok = slug.safeParse(req.params.orgSlug).success && (!req.params.propertySlug || slug.safeParse(req.params.propertySlug).success)
  if (!ok) return res.status(404).json({ success: false, message: 'This page does not exist.' })
  return next()
}

router.get('/stays/:orgSlug', readLimit, checkSlugs, handle((req) => getPublicOrganization(req.params.orgSlug)))
router.get('/stays/:orgSlug/:propertySlug', readLimit, checkSlugs, handle(async (req) => {
  const page = await getPublicProperty(req.params.orgSlug, req.params.propertySlug)
  return req.appState.bookings ? page : { ...page, reserve: null }
}))

router.post(
  '/stays/:orgSlug/:propertySlug/enquiries',
  checkSlugs,
  enquiryIpLimit,
  validate(z.object({
    name: z.string().trim().min(2, 'Enter your name.').max(100),
    phone: phoneField,
    email: z.string().trim().email('Enter a valid email.').max(120).optional().or(z.literal('')),
    gender: z.enum(['MALE', 'FEMALE', 'OTHER']).optional().or(z.literal('')),
    sharing: z.enum(['SINGLE', 'DOUBLE', 'TRIPLE', 'DORMITORY', 'ANY']).optional().or(z.literal('')),
    moveInDate: optionalDate,
    message: z.string().trim().max(1000).optional(),
    // Hidden field that people never fill; bots usually do.
    website: z.string().max(200).optional(),
  }).strict()),
  enquiryPhoneLimit,
  handle(async (req) => {
    if (req.body.website) return { received: true }
    const { website, ...data } = req.body
    const clean = { ...data, gender: data.gender || null, sharing: data.sharing || null, email: data.email || null }
    const { duplicate } = await createPublicEnquiry({ orgSlug: req.params.orgSlug, propertySlug: req.params.propertySlug, data: clean })
    return { received: true, duplicate }
  }, { status: 201, message: 'Thank you! We will call you soon.' })
)

// Online reservation: see the amount and UPI ID, pay, then send the transaction number.
const reserveIpLimit = rateLimit({
  name: 'reserve-ip', windowMs: HOUR, max: 8, key: byIp,
  message: 'Too many requests from this network. Please call us instead, or try again in an hour.',
})
const reservePhoneLimit = rateLimit({
  name: 'reserve-phone', windowMs: 24 * HOUR, max: 5, key: byBodyField('phone'),
  message: 'We already have your request. Please call us instead of sending it again.',
})
const reservationReadLimit = rateLimit({ name: 'reservation-read', windowMs: 15 * MINUTE, max: 120, key: byIp })

router.get('/stays/:orgSlug/:propertySlug/reserve', readLimit, checkSlugs, handle((req) => getReserveInfo(req.params.orgSlug, req.params.propertySlug)))
const reservationDetails = z.object({
  name: z.string().trim().min(2, 'Enter your name.').max(100),
  phone: phoneField,
  gender: z.enum(['MALE', 'FEMALE', 'OTHER'], { message: 'Choose your gender.' }),
  sharing: z.enum(['SINGLE', 'DOUBLE', 'TRIPLE', 'DORMITORY'], { message: 'Choose the room type.' }),
  moveInDate: z.string().trim().max(10),
  amount: z.number().int().positive(),
  // Hidden field that people never fill; bots usually do.
  website: z.string().max(200).optional(),
}).strict()
const reserveCheckLimit = rateLimit({ name: 'reserve-check-ip', windowMs: HOUR, max: 30, key: byIp, message: 'Too many tries from this network. Please call us instead.' })

router.post('/stays/:orgSlug/:propertySlug/reserve/check', bookingsOn, checkSlugs, reserveCheckLimit, validate(reservationDetails),
  handle(({ params, body: { website, ...data } }) => checkReservation(params.orgSlug, params.propertySlug, data)))

router.post(
  '/stays/:orgSlug/:propertySlug/reserve',
  bookingsOn,
  checkSlugs,
  reserveIpLimit,
  validate(reservationDetails.extend({
    utr: z.string().trim().regex(/^\d{12}$/, 'Enter the 12 digit UPI reference number (UTR) from your payment app.'),
  })),
  reservePhoneLimit,
  handle(async (req) => {
    if (req.body.website) return { token: null }
    const { website, ...data } = req.body
    return createReservation(req.params.orgSlug, req.params.propertySlug, data)
  }, { status: 201, message: 'Request sent.' })
)
const reservationPhotoLimit = rateLimit({
  name: 'reservation-photo', windowMs: HOUR, max: 12, key: byIp,
  message: 'Too many photos from this network. Your request is saved; you can show us the payment when we call.',
})
router.post('/reservations/:token/proof', reservationPhotoLimit, kycUpload, handle(
  (req) => addReservationProof(req.params.token, req.file),
  { status: 201, message: 'Photo added.' }
))
router.get('/reservations/:token', reservationReadLimit, handle((req) => getReservationStatus(req.params.token)))

// Guest passes: the gate QR form, the visitor's pass page, and the resident's approval link.
const visitIpLimit = rateLimit({
  name: 'visit-ip', windowMs: HOUR, max: 10,
  message: 'Too many visit requests from this network. Please ask at the gate.',
})
const visitResidentLimit = rateLimit({
  name: 'visit-resident', windowMs: HOUR, max: 6, key: byBodyField('residentPhone'),
  message: 'This resident has several requests waiting. Please call them, or try again in an hour.',
})
// The pass page checks for the answer every few seconds.
const passLimit = rateLimit({ name: 'visit-pass', windowMs: 15 * MINUTE, max: 300, key: byIp })
const approveLimit = rateLimit({ name: 'visit-approve', windowMs: 15 * MINUTE, max: 60, key: byIp })

router.get('/visit/:code', readLimit, handle((req) => getGateInfo(req.params.code)))
router.post(
  '/visit/:code',
  visitIpLimit,
  validate(visitSchema.extend({ residentPhone: phoneField })),
  visitResidentLimit,
  handle((req) => requestVisit(req.params.code, req.body), { status: 201, message: 'Request sent.' })
)
router.get('/pass/:token', passLimit, handle((req) => getVisitorPass(req.params.token)))
router.get('/approve/:token', approveLimit, handle((req) => getApproval(req.params.token)))
router.post('/approve/:token', approveLimit, validate(decisionSchema), handle((req) => decideByLink(req.params.token, req.body), { message: 'Saved.' }))

// A resident's private link: resident form, ID upload and documents to sign, without an app account.
const linkLimit = rateLimit({ name: 'resident-link', windowMs: 15 * MINUTE, max: 120, key: byIp })
router.use(
  '/resident/:token',
  linkLimit,
  residentDocsRouter({ resolveTenant: (req) => resolveTenantLink(req.params.token), verifiedBy: 'LINK' })
)

export default router
