import express from 'express'
import { z } from 'zod'

import { protect } from '../middlewares/authMiddleware.js'
import { validate, validateParams } from '../middlewares/validateMiddleware.js'
import { handle, objectId } from '../utils/http.js'
import { MAX_FACILITIES, MAX_FACILITY_LENGTH, MAX_PRICE } from '../constants/facilities.js'
import { applyRentChange, getPricing, residentsOnOtherRent, savePropertyOffer, saveRoomOffer } from '../services/pricingService.js'

const router = express.Router()
router.use(protect)

const rupees = z.number({ message: 'Enter an amount in rupees.' }).int('Use whole rupees.').min(0, 'An amount cannot be negative.').max(MAX_PRICE)
const offer = z.object({
  // null = not given ("Ask for price").
  monthlyPrice: rupees.min(1, 'Leave the price empty if you do not want to show one.').nullable(),
  deposit: rupees.nullable(),
  facilities: z.array(z.string().trim().min(1).max(MAX_FACILITY_LENGTH)).max(MAX_FACILITIES),
}).strict()
const propertyParams = validateParams(z.object({ propertyId: objectId }))

router.get('/property/:propertyId', propertyParams, handle((req) => getPricing({ user: req.user, propertyId: req.params.propertyId })))

router.put('/property/:propertyId', propertyParams, validate(offer), handle(
  (req) => savePropertyOffer({ user: req.user, propertyId: req.params.propertyId, data: req.body }),
  { message: 'Prices saved. Rent of current residents is unchanged.' }
))

router.put('/room/:roomId', validateParams(z.object({ roomId: objectId })), validate(offer), handle(
  (req) => saveRoomOffer({ user: req.user, roomId: req.params.roomId, data: req.body }),
  { message: 'Room price saved. Rent of current residents is unchanged.' }
))

router.get('/property/:propertyId/residents', propertyParams, handle((req) => residentsOnOtherRent({ user: req.user, propertyId: req.params.propertyId })))

router.post('/property/:propertyId/residents', propertyParams, validate(z.object({
  confirm: z.literal(true, { message: 'Confirm the change first.' }),
  changes: z.array(z.object({ planId: objectId, currentRent: rupees, newRent: rupees.min(1) }).strict()).min(1, 'Choose at least one resident.').max(500),
}).strict()), handle(
  (req) => applyRentChange({ user: req.user, propertyId: req.params.propertyId, changes: req.body.changes }),
  { message: 'Rent changed for the chosen residents.' }
))

export default router
