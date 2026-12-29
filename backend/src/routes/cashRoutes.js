import express from 'express'
import { z } from 'zod'
import { protect } from '../middlewares/authMiddleware.js'
import { authorizeRoles } from '../middlewares/roleMiddleware.js'
import { validate, validateParams, validateQuery } from '../middlewares/validateMiddleware.js'
import { decideHandover, getCashBook, handOver, listCash, startCounting } from '../services/cashService.js'
import { closeDay, dayWorkbook, getDay, listDay } from '../services/endOfDayService.js'
import { saveKeyOf } from '../services/saveOnce.js'
import { MONTH_PATTERN } from '../utils/dueState.js'
import { handle, idParam, objectId } from '../utils/http.js'

const day = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/, 'Choose a date.')
const money = z.number({ message: 'Enter the amount.' }).min(0, 'The amount cannot be below zero.').max(100_000_000, 'That amount is too large.')
const text = (max) => z.string().trim().max(max).transform((v) => v || null).nullable().optional()
const roles = [protect, authorizeRoles('BUSINESS_OWNER', 'LANDLORD', 'PROPERTY_MANAGER')]

export const cashRouter = express.Router()
cashRouter.use(...roles)
cashRouter.get('/', handle((req) => listCash(req.user)))
// Without a manager: the manager who is asking.
cashRouter.get('/book', validateQuery(z.object({ managerId: objectId.optional(), month: z.string().regex(MONTH_PATTERN, 'Choose a month.').optional() })), handle((req) => getCashBook({ user: req.user, ...req.validatedQuery })))
cashRouter.put('/start/:managerId', validateParams(idParam('managerId')), validate(z.object({ day, amount: money }).strict()), handle((req) => startCounting({ user: req.user, managerId: req.params.managerId, ...req.body }), { message: 'Counting started.' }))
cashRouter.post('/handovers', validate(z.object({ managerId: objectId.optional(), day, amount: money.min(1, 'Enter the amount.'), note: text(200) }).strict()), handle((req) => handOver({ user: req.user, key: saveKeyOf(req), ...req.body }), { status: 201, message: 'Handover saved.' }))
cashRouter.post('/handovers/:id/answer', validateParams(idParam()), validate(z.object({ received: z.boolean(), reason: text(200) }).strict()), handle((req) => decideHandover({ user: req.user, id: req.params.id, ...req.body }), { message: 'Saved.' }))

export const endOfDayRouter = express.Router()
const place = validateParams(idParam('propertyId'))
const ofDay = validateQuery(z.object({ day: day.optional() }))
endOfDayRouter.use(...roles)
endOfDayRouter.get('/', ofDay, handle((req) => listDay({ user: req.user, ...req.validatedQuery })))
endOfDayRouter.get('/:propertyId', place, ofDay, handle((req) => getDay({ user: req.user, propertyId: req.params.propertyId, ...req.validatedQuery })))
endOfDayRouter.get('/:propertyId/excel', place, ofDay, handle(async (req, res) => {
  const { fileName, buffer } = await dayWorkbook({ user: req.user, propertyId: req.params.propertyId, ...req.validatedQuery })
  res.set({ 'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'Content-Disposition': `attachment; filename="${fileName}"`, 'Cache-Control': 'private, no-store' })
  res.send(buffer)
}))
// `seen` is what the page said should be in hand when the cash was counted.
endOfDayRouter.post('/:propertyId/close', place, validate(z.object({ day, note: text(500), counted: money.nullable().optional(), seen: z.number().nullable().optional(), reason: text(300) }).strict()), handle((req) => closeDay({ user: req.user, key: saveKeyOf(req), propertyId: req.params.propertyId, ...req.body }), { status: 201, message: 'The day is closed.' }))
